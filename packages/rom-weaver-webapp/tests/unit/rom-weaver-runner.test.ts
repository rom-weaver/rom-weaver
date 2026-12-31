import {
  attachOpfsProxyChannel,
  createOpfsProxyChannel,
  OPFS_PROXY_GLOBAL_POISONED_INDEX,
} from "../../src/wasm/browser-opfs-proxy-channel.ts";
import {
  OpfsProxyClient,
  OpfsProxyError,
  resolveProxyPoisonFailure,
} from "../../src/wasm/browser-opfs-proxy-client.ts";
import { annotateThreadWorkerError, createEngineCrashError } from "../../src/wasm/browser-wasi-thread-errors.ts";
import { toRomWeaverError } from "../../src/lib/errors.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerRomWeaverShutdown } from "../../src/wasm/browser-opfs-shutdown.ts";

const state = vi.hoisted(() => ({
  browser: true,
  clients: [] as Array<Record<string, unknown>>,
  createScratch: vi.fn(),
  disposeAll: vi.fn(async () => undefined),
  engineLoad: Promise.resolve() as Promise<void>,
  forced: vi.fn((request: unknown, threads: number) => ({ ...(request as object), forcedThreads: threads })),
  initOptions: [] as unknown[],
  markStale: vi.fn(),
  run: vi.fn(),
  removeScratch: vi.fn(),
  storageRequest: vi.fn(async (_request: { action: string }) => ({
    success: true,
    entries: [] as Array<{ kind: "directory"; path: string }>,
  })),
  supportsThreads: vi.fn((command: { type?: string }) => command.type !== "probe"),
  virtualFiles: [] as Array<{ path: string; source?: unknown; useProxyHandle?: boolean }>,
}));

vi.mock("../../src/lib/errors.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/errors.ts")>()),
  OUT_OF_MEMORY_MESSAGE_REGEX: /out of memory|cannot enlarge memory|ENOMEM/i,
}));
vi.mock("../../src/lib/logging.ts", () => ({
  createLogger: () => ({ trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));
vi.mock("../../src/lib/perf/op-perf-marks.ts", () => ({ markWasmFinished: vi.fn() }));
vi.mock("../../src/lib/runtime/compression-thread-budget.ts", () => ({ toThreadBudget: (value: unknown) => value }));
vi.mock("../../src/lib/runtime/op-memory-estimate.ts", () => ({
  estimateOpWorkingSetBytes: vi.fn(() => 100),
  estimateScheduledThreads: vi.fn((_command: unknown, _bytes: number, requested: number) => Math.min(2, requested)),
  isMobileRuntime: vi.fn(() => false),
  resolveAppleMobileSharedMemoryMaximumPages: vi.fn(() => undefined),
  resolveMemoryCeilingBytes: vi.fn(() => 1024 * 1024),
}));
vi.mock("../../src/lib/runtime/perf-latency.ts", () => ({ perfNow: vi.fn(() => 10), recordCommandLatency: vi.fn() }));
vi.mock("../../src/lib/runtime/run-options.ts", () => ({ toRomWeaverOptions: (options: object) => options }));
vi.mock("../../src/platform/shared/compression-options.ts", () => ({ getDefaultBrowserThreadCount: vi.fn(() => 4) }));
vi.mock("../../src/wasm/index.ts", () => ({
  collectRomWeaverRunInputPaths: vi.fn(
    (_request: { args?: { input?: unknown } }, options?: { knownInputPaths?: string[] }) =>
      options?.knownInputPaths ??
      (Array.isArray(_request.args?.input) ? _request.args.input : [_request.args?.input].filter(Boolean)),
  ),
  createRomWeaverCommand: vi.fn((type: string, args: unknown) => ({ type, args })),
  readRomWeaverRequestedThreadCount: vi.fn(() => 8),
  readRomWeaverRunInputCommand: vi.fn((request: unknown) => request),
  romWeaverCommandSupportsThreads: state.supportsThreads,
  withRomWeaverForcedThreads: state.forced,
}));
vi.mock("../../src/wasm/workers/browser-worker-client.ts", () => ({
  createBrowserWorkerClient: vi.fn(() => {
    const client = {
      dispose: vi.fn(async () => undefined),
      init: vi.fn(async (options: unknown) => {
        state.initOptions.push(options);
        await state.engineLoad;
        return { mode: "browser-opfs", threaded: true, wasmUrl: "/worker.wasm" };
      }),
      runJson: state.run,
      terminate: vi.fn(() => registerRomWeaverShutdown(client.whenClosed())),
      whenClosed: vi.fn(async () => undefined),
    };
    state.clients.push(client);
    return client;
  }),
}));
vi.mock("../../src/wasm/workers/worker-trace-format.ts", () => ({
  formatCommandForTrace: (command: unknown) => String((command as { type?: string })?.type ?? "unknown"),
}));
vi.mock("../../src/webapp/build-version.ts", () => ({ APP_VERSION: "1.2.3" }));
vi.mock("../../src/workers/protocol/browser-opfs-source-ref.ts", () => ({ getStagedInputMs: vi.fn(() => undefined) }));
vi.mock("../../src/workers/protocol/opfs-path.ts", () => ({
  getManagedOpfsFileHandle: state.createScratch,
  removeManagedOpfsPath: state.removeScratch,
}));
vi.mock("../../src/workers/protocol/browser-opfs-worker-client.ts", () => ({
  requestBrowserOpfsStorage: state.storageRequest,
}));
vi.mock("../../src/workers/protocol/browser-virtual-files.ts", () => ({
  getActiveBrowserVirtualFiles: () => state.virtualFiles,
}));
vi.mock("../../src/workers/shared/runtime-env.ts", () => ({ isBrowserRuntime: () => state.browser }));
vi.mock("../../src/workers/rom-weaver/rom-weaver-run-events.ts", () => ({
  getRomWeaverRunEventDetails: (event: unknown) => (event as { details?: unknown })?.details,
  getRomWeaverRunEventElapsedMs: (event: unknown) => (event as { elapsed_ms?: number })?.elapsed_ms,
  isRomWeaverTerminalRunEvent: (event: unknown) => (event as { status?: string })?.status === "succeeded",
}));
vi.mock("../../src/workers/rom-weaver/runner-control.ts", async () =>
  vi.importActual<typeof import("../../src/workers/rom-weaver/runner-control.ts")>(
    "../../src/workers/rom-weaver/runner-control.ts",
  ),
);

const {
  getRomWeaverRunnerMetadata,
  preloadRomWeaverSaveModule,
  resetRomWeaverRunner,
  runRomWeaverJson,
  warmupRomWeaverRunner,
} = await import("../../src/workers/rom-weaver/rom-weaver-runner.ts");

const { resetBrowserTransientOpfs } = await import("../../src/storage/browser/browser-opfs-cleanup.ts");
const { estimateOpWorkingSetBytes, isMobileRuntime } = await import("../../src/lib/runtime/op-memory-estimate.ts");

const command = (type: string, input: unknown = "/work/input.bin") => ({ type, args: { input } }) as never;
const success = (details: unknown = {}) => ({
  events: [{ details, elapsed_ms: 42, status: "succeeded" }],
  exitCode: 0,
  ok: true,
});

beforeEach(async () => {
  await resetRomWeaverRunner({ terminate: true });
  await resetBrowserTransientOpfs();
  state.storageRequest.mockClear();
  state.browser = true;
  state.clients.length = 0;
  state.initOptions.length = 0;
  state.virtualFiles = [];
  state.run.mockReset();
  state.run.mockResolvedValue(success());
  state.createScratch.mockReset().mockRejectedValue(new Error("OPFS unavailable"));
  state.removeScratch.mockReset().mockResolvedValue(undefined);
  state.forced.mockClear();
  state.markStale.mockClear();
  vi.stubGlobal("crossOriginIsolated", true);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      arrayBuffer: async () => new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]).buffer,
      clone() {
        return this;
      },
      ok: true,
      status: 200,
      statusText: "OK",
    })),
  );
  vi.spyOn(WebAssembly, "compileStreaming").mockRejectedValue(new Error("wrong MIME"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("run scratch ownership", () => {
  it("registers the run id before dispatch and passes it and the app version alongside the caller environment", async () => {
    state.run.mockImplementationOnce(async (_request, options) => {
      expect(options.env).toMatchObject({
        CUSTOM: "kept",
        ROM_WEAVER_APP_VERSION: "1.2.3",
        ROM_WEAVER_OPFS_RUN_ID: expect.any(String),
      });
      expect(options.env.ROM_WEAVER_OPFS_RUN_ID).not.toBe("caller-id");
      const path = `/rom-weaver-out/rw-${options.env.ROM_WEAVER_OPFS_RUN_ID}-1`;
      state.storageRequest.mockResolvedValueOnce({ success: true, entries: [{ kind: "directory", path }] });
      await resetBrowserTransientOpfs();
      expect(state.storageRequest).toHaveBeenCalledWith({ action: "remove", filePath: `/work${path}` });
      return success();
    });
    await runRomWeaverJson(command("probe"), { env: { CUSTOM: "kept", ROM_WEAVER_OPFS_RUN_ID: "caller-id" } });
  });

  it("releases the run id after success so Reset does not rescan it", async () => {
    await runRomWeaverJson(command("probe"));
    await resetBrowserTransientOpfs();
    expect(state.storageRequest).not.toHaveBeenCalled();
  });

  it("keeps a successful run's id for Reset when scratch cleanup failed", async () => {
    state.run.mockResolvedValueOnce({ ...success(), scratchCleanupFailed: true });
    await expect(runRomWeaverJson(command("probe"))).resolves.toMatchObject({ ok: true, scratchCleanupFailed: true });
    const runId = state.run.mock.calls.at(-1)?.[1]?.env?.ROM_WEAVER_OPFS_RUN_ID;
    const path = `/rom-weaver-out/rw-${runId}-1`;
    state.storageRequest.mockResolvedValueOnce({ success: true, entries: [{ kind: "directory", path }] });
    await resetBrowserTransientOpfs();
    expect(state.storageRequest).toHaveBeenCalledWith({ action: "remove", filePath: `/work${path}` });
    state.storageRequest.mockClear();
    await resetBrowserTransientOpfs();
    expect(state.storageRequest).not.toHaveBeenCalled();
  });

  it.each(["resolved", "rejected"])("keeps the run id after a %s failure for Reset", async (kind) => {
    const error = new Error("scratch cleanup failed");
    if (kind === "resolved") state.run.mockResolvedValueOnce({ ok: false, exitCode: 1, events: [], error });
    else state.run.mockRejectedValueOnce(error);
    await runRomWeaverJson(command("probe")).catch(() => undefined);
    const runId = state.run.mock.calls.at(-1)?.[1]?.env?.ROM_WEAVER_OPFS_RUN_ID;
    expect(runId).toEqual(expect.any(String));
    const path = `/rom-weaver-out/rw-${runId}-1`;
    state.storageRequest.mockResolvedValueOnce({ success: true, entries: [{ kind: "directory", path }] });
    await resetBrowserTransientOpfs();
    expect(state.storageRequest).toHaveBeenCalledWith({ action: "remove", filePath: `/work${path}` });
    state.storageRequest.mockClear();
    await resetBrowserTransientOpfs();
    expect(state.storageRequest).not.toHaveBeenCalled();
  });

  it("keeps an aborted run id even when its worker resolves late", async () => {
    let resolveRun!: (result: ReturnType<typeof success>) => void;
    state.run.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveRun = resolve;
      }),
    );
    const controller = new AbortController();
    const pending = runRomWeaverJson(command("probe"), { signal: controller.signal });
    await vi.waitFor(() => expect(state.run).toHaveBeenCalled());
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    resolveRun(success());
    await Promise.resolve();
    await resetBrowserTransientOpfs();
    expect(state.storageRequest).toHaveBeenCalledExactlyOnceWith({ action: "list-metadata" });
  });
});

describe("browser runner lifecycle", () => {
  it("warms one client, reuses its metadata, and forwards the resolved init options", async () => {
    const ready = await warmupRomWeaverRunner("auto");
    expect(ready).toMatchObject({ mode: "browser-opfs", threaded: true });
    expect(await getRomWeaverRunnerMetadata()).toEqual(ready);
    expect(state.clients).toHaveLength(1);
    expect(state.initOptions[0]).toMatchObject({
      defaultThreads: 4,
      opfsProxyWorkerUrl: expect.any(String),
      runtimeMounts: ["/work"],
      threadWorkerUrl: expect.any(String),
      wasmUrl: expect.any(String),
      workGuestPath: "/work",
    });
  });

  it("rejects warmup and metadata outside a browser runtime", async () => {
    state.browser = false;
    await expect(warmupRomWeaverRunner()).rejects.toThrow("only available in browser runtimes");
    await expect(getRomWeaverRunnerMetadata()).rejects.toThrow("only available in browser runtimes");
  });

  it("requires shared memory and cross-origin isolation before creating a worker", async () => {
    vi.stubGlobal("crossOriginIsolated", false);
    await resetRomWeaverRunner({ terminate: true });
    await expect(warmupRomWeaverRunner()).rejects.toThrow(/SharedArrayBuffer and cross-origin isolation/);
    expect(state.clients).toHaveLength(1);
    expect(state.clients[0]?.init).not.toHaveBeenCalled();
    expect(state.clients[0]?.terminate).toHaveBeenCalled();
  });

  it("rebuilds the warm pool when the thread seed changes", async () => {
    await warmupRomWeaverRunner(2);
    await warmupRomWeaverRunner(8);
    expect(state.clients).toHaveLength(2);
  });

  it("resets gracefully and can hard-terminate the pool", async () => {
    await warmupRomWeaverRunner();
    await resetRomWeaverRunner();
    expect(state.clients[0]?.terminate).toHaveBeenCalled();
    await warmupRomWeaverRunner();
    await resetRomWeaverRunner({ terminate: true });
    expect(state.clients[1]?.terminate).toHaveBeenCalled();
  });

  it.each([false, true])("concurrent resets wait for closure (hard=%s)", async (hard) => {
    await warmupRomWeaverRunner();
    let acknowledge!: () => void;
    const closed = new Promise<void>((resolve) => {
      acknowledge = resolve;
    });
    vi.mocked(state.clients[0]?.whenClosed as () => Promise<void>).mockReturnValue(closed);
    const firstDone = vi.fn();
    const secondDone = vi.fn();
    const first = resetRomWeaverRunner({ terminate: hard }).then(firstDone);
    const second = resetRomWeaverRunner({ terminate: hard }).then(secondDone);
    try {
      await vi.waitFor(() => expect(state.clients[0]?.terminate).toHaveBeenCalled());
      expect(firstDone).not.toHaveBeenCalled();
      expect(secondDone).not.toHaveBeenCalled();
    } finally {
      acknowledge();
      await Promise.all([first, second]);
    }
    expect(firstDone).toHaveBeenCalledOnce();
    expect(secondDone).toHaveBeenCalledOnce();
  });
});

describe("the save module", () => {
  const savesFetched = () =>
    vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("rom-weaver-save.wasm")).length;

  // The module stays cached for the page, so these steps share one test.
  it("downloads for the first save only, and reaches save commands alone", async () => {
    await runRomWeaverJson(command("probe"));
    expect(savesFetched()).toBe(0);
    expect(state.run.mock.calls.at(-1)?.[1]).not.toHaveProperty("saveWasmUrl");

    // Without cross-origin isolation no module can run, so the page downloads none.
    vi.stubGlobal("crossOriginIsolated", false);
    await preloadRomWeaverSaveModule();
    expect(savesFetched()).toBe(0);
    vi.stubGlobal("crossOriginIsolated", true);

    // A cancelled save stops waiting for the download, which the next save shares.
    let finishDownload!: () => void;
    const downloaded = new Promise<void>((resolve) => {
      finishDownload = resolve;
    });
    const respond = globalThis.fetch;
    const slowFetch: typeof fetch = async (...args) => {
      await downloaded;
      return respond(...args);
    };
    vi.stubGlobal("fetch", vi.fn(slowFetch));
    const controller = new AbortController();
    const cancelled = runRomWeaverJson(command("save"), { signal: controller.signal });
    await vi.waitFor(() => expect(savesFetched()).toBe(1));
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    expect(state.run).toHaveBeenCalledTimes(1);

    const preloaded = preloadRomWeaverSaveModule();
    const saved = runRomWeaverJson(command("save"));
    finishDownload();
    await Promise.all([preloaded, saved]);
    expect(savesFetched()).toBe(1);
    expect(state.run.mock.calls.at(-1)?.[1]).toMatchObject({
      saveModule: expect.any(WebAssembly.Module),
      saveWasmUrl: expect.stringContaining("rom-weaver-save.wasm"),
    });
  });
});

describe("runRomWeaverJson", () => {
  it.each(["error", "cancel"])("waits for closure before strict compress scratch deletion (%s)", async (outcome) => {
    await warmupRomWeaverRunner();
    state.createScratch.mockResolvedValue({});
    let acknowledge!: () => void;
    const closed = new Promise<void>((resolve) => {
      acknowledge = resolve;
    });
    vi.mocked(state.clients[0]?.whenClosed as () => Promise<void>).mockReturnValue(closed);
    const controller = new AbortController();
    if (outcome === "error") state.run.mockRejectedValueOnce(new Error("compression failed"));
    if (outcome === "cancel") state.run.mockReturnValueOnce(new Promise(() => undefined));
    const pending = runRomWeaverJson(command("compress"), { signal: controller.signal }).then(
      (result) => ({ result, error: undefined }),
      (error: Error) => ({ result: undefined, error }),
    );
    await vi.waitFor(() => expect(state.run).toHaveBeenCalled());
    if (outcome === "cancel") controller.abort();
    try {
      await vi.waitFor(() => expect(state.clients[0]?.terminate).toHaveBeenCalled());
      expect(state.removeScratch).not.toHaveBeenCalled();
    } finally {
      acknowledge();
    }
    const settled = await pending;
    expect(state.removeScratch).toHaveBeenCalledWith(expect.stringMatching(/^\/work\/rw-tmp-/), undefined, {
      busyRetryDelaysMs: [50, 100, 200, 400, 800, 1600, 3200],
      ignoreErrors: false,
    });
    if (outcome === "error") expect(settled.error?.message).toBe("compression failed");
    if (outcome === "cancel") expect(settled.error).toMatchObject({ name: "AbortError", code: "CANCELLED" });
  });

  it("keeps the runner warm and removes the scratch in the background after a successful compress", async () => {
    await warmupRomWeaverRunner();
    state.createScratch.mockResolvedValue({});
    state.removeScratch.mockRejectedValueOnce(new DOMException("still owned", "NoModificationAllowedError"));
    await expect(runRomWeaverJson(command("compress"))).resolves.toEqual(success());
    expect(state.clients[0]?.terminate).not.toHaveBeenCalled();
    expect(state.removeScratch).toHaveBeenCalledWith(expect.stringMatching(/^\/work\/rw-tmp-/), undefined, {
      busyRetryDelaysMs: [50, 100, 200, 400, 800, 1600, 3200],
    });
  });

  it("preserves the command error when strict scratch removal also fails", async () => {
    state.createScratch.mockResolvedValue({});
    state.run.mockRejectedValueOnce(new Error("compression failed"));
    state.removeScratch.mockRejectedValueOnce(new Error("remove failed"));
    await expect(runRomWeaverJson(command("compress"))).rejects.toThrow("compression failed");
    expect(state.removeScratch).toHaveBeenCalledTimes(1);
  });

  it("scopes active virtual files, adds defaults, and forces an allotted thread count", async () => {
    state.virtualFiles = [
      { path: "/work/input.bin", source: new Uint8Array([1, 2, 3]) },
      { path: "/work/other.bin", source: new Uint8Array([4]) },
    ];
    const traceLines: string[] = [];
    const result = await runRomWeaverJson(command("compress", "/work/input.bin"), {
      onTraceNonJsonLine: (line) => traceLines.push(line),
      virtualFiles: [{ path: "/work/config.json" }],
    });

    expect(result).toEqual(success());
    expect(state.run).toHaveBeenCalledWith(
      expect.objectContaining({ forcedThreads: 2 }),
      expect.objectContaining({
        interactiveSelectionEnabled: true,
        invalidateMountCacheAfterRun: true,
        virtualFiles: [state.virtualFiles[0], { path: "/work/config.json" }],
      }),
    );
    expect(traceLines.some((line) => line.includes("activeVirtualFiles"))).toBe(true);
  });

  it.each(["cue", "gdi"])("keeps all active files for %s disc compression", async (sheet) => {
    state.virtualFiles = [
      { path: `/work/disc.${sheet}`, source: new Uint8Array([1]) },
      { path: "/work/disc.bin", source: new Uint8Array([2]) },
    ];
    await runRomWeaverJson(command("compress", `/work/disc.${sheet}`));
    expect(state.run).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ virtualFiles: state.virtualFiles }),
    );
  });

  it("rejects before dispatch when already aborted and terminates an active run on abort", async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    await expect(runRomWeaverJson(command("probe"), { signal: preAborted.signal })).rejects.toMatchObject({
      code: "CANCELLED",
      name: "AbortError",
    });

    let rejectRun!: (error: unknown) => void;
    state.run.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectRun = reject;
      }),
    );
    const controller = new AbortController();
    const pending = runRomWeaverJson(command("probe"), { signal: controller.signal });
    await vi.waitFor(() => expect(state.run).toHaveBeenCalled());
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "CANCELLED", name: "AbortError" });
    expect(state.clients.at(-1)?.terminate).toHaveBeenCalled();
    rejectRun(new Error("late result"));
  });

  it("does not start a compress cancelled while its scratch directory is created", async () => {
    await warmupRomWeaverRunner();
    const controller = new AbortController();
    state.createScratch.mockImplementation(async () => {
      controller.abort();
      return {};
    });
    await expect(runRomWeaverJson(command("compress"), { signal: controller.signal })).rejects.toMatchObject({
      code: "CANCELLED",
      name: "AbortError",
    });
    expect(state.run).not.toHaveBeenCalled();
    expect(state.removeScratch).toHaveBeenCalledWith(
      expect.stringMatching(/^\/work\/rw-tmp-/),
      undefined,
      expect.objectContaining({ ignoreErrors: false }),
    );
    await expect(runRomWeaverJson(command("probe"))).resolves.toEqual(success());
  });

  describe("cancelled while the engine loads", () => {
    let finishLoad: () => void = () => undefined;

    beforeEach(() => {
      state.engineLoad = new Promise((resolve) => {
        finishLoad = resolve;
      });
    });

    afterEach(() => {
      finishLoad();
      state.engineLoad = Promise.resolve();
    });

    const cancelDuringLoad = async () => {
      const controller = new AbortController();
      const settled = vi.fn();
      void runRomWeaverJson(command("probe"), { signal: controller.signal }).then(settled, settled);
      await vi.waitFor(() => expect(state.clients[0]?.init).toHaveBeenCalled());
      controller.abort();
      await vi.waitFor(() =>
        expect(settled).toHaveBeenCalledWith(expect.objectContaining({ code: "CANCELLED", name: "AbortError" })),
      );
    };

    it("settles the run at once and leaves the shared warmup to other runs", async () => {
      const warmup = warmupRomWeaverRunner();
      const other = runRomWeaverJson(command("probe", "/work/other.bin"), { signal: new AbortController().signal });
      await cancelDuringLoad();

      finishLoad();
      await expect(warmup).resolves.toMatchObject({ mode: "browser-opfs" });
      await expect(other).resolves.toEqual(success());
      expect(state.run).toHaveBeenCalledOnce();
      expect(state.clients).toHaveLength(1);
      expect(state.clients[0]?.terminate).not.toHaveBeenCalled();
    });

    it("settles a run that loads its own engine, and ends that engine when it arrives", async () => {
      await cancelDuringLoad();

      finishLoad();
      await vi.waitFor(() => expect(state.clients[0]?.terminate).toHaveBeenCalledOnce());
      expect(state.run).not.toHaveBeenCalled();
      await expect(runRomWeaverJson(command("probe"))).resolves.toEqual(success());
    });
  });

  it.each(["OPFS proxy request timed out", "OPFS proxy is poisoned", "OPFS proxy died mid-request"])(
    "discards a runner after a resolved poisoned failure: %s",
    async (message) => {
      const original = new Error(message);
      original.name = "OpfsProxyError";
      const error = structuredClone(original);
      const failed = { events: [], exitCode: 1, ok: false, error };
      state.run.mockResolvedValueOnce(failed);
      await expect(runRomWeaverJson(command("compress"))).resolves.toBe(failed);
      expect(state.clients[0]?.terminate).toHaveBeenCalledOnce();
      await expect(runRomWeaverJson(command("compress"))).resolves.toEqual(success());
      expect(state.clients).toHaveLength(2);
    },
  );

  it("discards a runner after a thread-annotated failure on a poisoned proxy", async () => {
    const channel = createOpfsProxyChannel(1);
    const runnerClient = new OpfsProxyClient(channel);
    // A thread worker attaches the same SharedArrayBuffers and marks the proxy dead.
    const threadChannel = attachOpfsProxyChannel(channel.transfer);
    Atomics.store(threadChannel.global, OPFS_PROXY_GLOBAL_POISONED_INDEX, 1);
    const threadFailure = annotateThreadWorkerError(
      new OpfsProxyError("OPFS proxy is poisoned", 29),
      { index: 1, tid: 3 },
      "worker.js",
    );
    const wrapped = new Error(`wasi thread 3 failed before completion: ${threadFailure.message}`);
    const fallback = new Error("wasi thread 3 failed in browser worker 1");
    for (const failure of [wrapped, fallback]) {
      const error = structuredClone(resolveProxyPoisonFailure(failure, runnerClient) as Error);
      state.run.mockResolvedValueOnce({ events: [], exitCode: 1, ok: false, error });
      await runRomWeaverJson(command("compress"));
    }
    expect(state.clients).toHaveLength(2);
    expect(state.clients[0]?.terminate).toHaveBeenCalledOnce();
    expect(state.clients[1]?.terminate).toHaveBeenCalledOnce();
  });

  it("reuses the runner after a thread failure when the proxy is healthy", async () => {
    const healthyClient = new OpfsProxyClient(createOpfsProxyChannel(1));
    const error = structuredClone(
      resolveProxyPoisonFailure(new Error("wasi thread 3 failed in browser worker 1"), healthyClient) as Error,
    );
    state.run.mockResolvedValueOnce({ events: [], exitCode: 1, ok: false, error });
    await runRomWeaverJson(command("compress"));
    await runRomWeaverJson(command("compress"));
    expect(state.clients).toHaveLength(1);
    expect(state.clients[0]?.terminate).not.toHaveBeenCalled();
  });

  it("discards a runner after a resolved out-of-memory failure", async () => {
    const failed = { events: [], exitCode: 1, ok: false, error: new Error("Out of memory") };
    state.run.mockResolvedValueOnce(failed);
    await expect(runRomWeaverJson(command("compress"))).resolves.toBe(failed);
    expect(state.clients[0]?.terminate).toHaveBeenCalledOnce();
    await runRomWeaverJson(command("compress"));
    expect(state.clients).toHaveLength(2);
  });

  it("discards a runner whose engine crashed, with its blocked threads", async () => {
    const error = createEngineCrashError(new WebAssembly.RuntimeError("unreachable"), 7);
    state.run.mockRejectedValueOnce(error);
    await expect(runRomWeaverJson(command("compress"))).rejects.toBe(error);
    expect(toRomWeaverError(error).code).toBe("WORKER_FAILED");
    expect(state.clients[0]?.terminate).toHaveBeenCalledOnce();
    await expect(runRomWeaverJson(command("compress"))).resolves.toEqual(success());
    expect(state.clients).toHaveLength(2);
  });

  it("discards a runner after a rejected poisoned failure and preserves the error", async () => {
    const error = new Error("OPFS proxy is poisoned");
    error.name = "OpfsProxyError";
    state.run.mockRejectedValueOnce(error);
    await expect(runRomWeaverJson(command("compress"))).rejects.toBe(error);
    expect(state.clients[0]?.terminate).toHaveBeenCalledOnce();
    await runRomWeaverJson(command("compress"));
    expect(state.clients).toHaveLength(2);
  });

  it.each([
    "network failed",
    "OPFS proxy slot acquisition timed out",
    "OPFS proxy op 1 failed errno=44 (missing file)",
  ])("reuses runners after recoverable failures: %s", async (message) => {
    const error = new Error(message);
    error.name = "OpfsProxyError";
    const failed = { events: [], exitCode: 1, ok: false, error };
    state.run.mockResolvedValueOnce(failed).mockRejectedValueOnce(error);
    await expect(runRomWeaverJson(command("compress"))).resolves.toBe(failed);
    await expect(runRomWeaverJson(command("compress"))).rejects.toBe(error);
    await runRomWeaverJson(command("compress"));
    expect(state.clients).toHaveLength(1);
    expect(state.clients[0]?.terminate).not.toHaveBeenCalled();
  });

  it("terminates a failed runner on an out-of-memory result and propagates other errors", async () => {
    state.run.mockRejectedValueOnce(new Error("Out of memory"));
    await expect(runRomWeaverJson(command("compress"))).rejects.toThrow("Out of memory");
    expect(state.clients.at(-1)?.terminate).toHaveBeenCalled();

    state.run.mockRejectedValueOnce(new Error("network failed"));
    await expect(runRomWeaverJson(command("probe"))).rejects.toThrow("network failed");
  });
});

describe("desktop idle runner trim", () => {
  const HEAVY_WORKING_SET = 64 * 1024 * 1024;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const terminatedCount = () =>
    state.clients.filter((client) => vi.mocked(client.terminate as () => void).mock.calls.length > 0).length;

  // Run light operations at once so that many runners exist. All but `stillRunning` finish and go idle, and later
  // runs resolve at once.
  const runConcurrentBurst = async (count = 2, stillRunning = 0) => {
    const finishRuns: Array<() => void> = [];
    state.run.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishRuns.push(() => resolve(success()));
        }),
    );
    const runs = Array.from({ length: count }, (_, index) => runRomWeaverJson(command("probe", `/work/${index}.bin`)));
    await vi.waitFor(() => expect(finishRuns).toHaveLength(count));
    for (const finish of finishRuns.slice(0, count - stillRunning)) finish();
    await Promise.all(runs.slice(0, count - stillRunning));
    state.run.mockReset();
    state.run.mockResolvedValue(success());
    expect(state.clients).toHaveLength(count);
    return {
      finishRest: async () => {
        for (const finish of finishRuns.slice(count - stillRunning)) finish();
        await Promise.all(runs);
      },
    };
  };

  const createTwoIdleRunners = async () => {
    await Promise.all([getRomWeaverRunnerMetadata(), getRomWeaverRunnerMetadata()]);
  };

  it("keeps idle runners through a burst, then trims to one after a quiet period", async () => {
    await runConcurrentBurst();

    await vi.advanceTimersByTimeAsync(29_000);
    expect(terminatedCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(terminatedCount()).toBe(1);

    // The kept runner serves the next operation without creating a new one.
    await expect(runRomWeaverJson(command("probe"))).resolves.toEqual(success());
    expect(state.clients).toHaveLength(2);
  });

  it("re-arms the quiet period on every release", async () => {
    await runConcurrentBurst();
    await vi.advanceTimersByTimeAsync(20_000);
    await runRomWeaverJson(command("probe", "/work/c.bin"));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(terminatedCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(terminatedCount()).toBe(1);
  });

  it("keeps a lone runner warm after heavy work", async () => {
    vi.mocked(estimateOpWorkingSetBytes).mockReturnValueOnce(HEAVY_WORKING_SET);
    await runRomWeaverJson(command("probe"));
    expect(state.clients).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(31_000);
    expect(terminatedCount()).toBe(0);
  });

  it("trims idle runners while a long operation keeps running", async () => {
    const burst = await runConcurrentBurst(3, 1);

    await vi.advanceTimersByTimeAsync(30_000);
    // Two runners went idle; one stays warm, and the running one is untouched.
    expect(terminatedCount()).toBe(1);

    await burst.finishRest();
    expect(terminatedCount()).toBe(1);
  });

  it("cancels a pending trim when the runner is reset", async () => {
    await runRomWeaverJson(command("probe"));
    await resetRomWeaverRunner({ terminate: true });
    const before = state.clients.length;
    await createTwoIdleRunners();
    const created = state.clients.slice(before);
    expect(created).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(31_000);
    for (const client of created) expect(client.terminate).not.toHaveBeenCalled();
  });

  it("never arms the desktop trim on mobile", async () => {
    vi.mocked(isMobileRuntime).mockReturnValue(true);
    try {
      await runRomWeaverJson(command("probe"));
      // Mobile releases its idle runner after its own short debounce.
      await vi.advanceTimersByTimeAsync(250);
      expect(terminatedCount()).toBe(1);

      await createTwoIdleRunners();
      const afterRelease = terminatedCount();
      await vi.advanceTimersByTimeAsync(31_000);
      expect(terminatedCount()).toBe(afterRelease);
    } finally {
      vi.mocked(isMobileRuntime).mockReturnValue(false);
    }
  });

  it("keeps a light runner over a heavy one in the recycle after heavy work", async () => {
    await runConcurrentBurst();

    // The heavy operation reuses one warm runner and is released last, so that runner is the most recently used.
    vi.mocked(estimateOpWorkingSetBytes).mockReturnValueOnce(HEAVY_WORKING_SET);
    await runRomWeaverJson(command("probe", "/work/heavy.bin"));
    const heavyClient = state.run.mock.contexts.at(-1) as Record<string, unknown> | undefined;
    const lightClient = state.clients.find((client) => client !== heavyClient);
    expect(state.clients).toHaveLength(2);
    expect(heavyClient).toBeDefined();

    await vi.advanceTimersByTimeAsync(1_000);
    expect(heavyClient?.terminate).toHaveBeenCalled();
    expect(lightClient?.terminate).not.toHaveBeenCalled();
  });
});

describe("runner diagnostics and batch plans", () => {
  it("plans extraction waves from the terminal details", async () => {
    state.run.mockResolvedValueOnce(
      success({ extract_batch_plan: { waves: [{ jobs: [0, "2", -1, "bad"], threads_per_job: 2.9 }, null] } }),
    );
    const plan = await runRomWeaverJson(command("plan-extract-batch"));
    expect(plan).toMatchObject({ ok: true });

    state.run.mockResolvedValueOnce(success({}));
    await expect(runRomWeaverJson(command("plan-extract-batch"))).resolves.toEqual(success({}));
  });

  it("falls back to a serial extraction when the planner returns a malformed plan", async () => {
    state.run
      .mockResolvedValueOnce(success({ extract_batch_plan: { waves: [null] } }))
      .mockResolvedValueOnce(success({ extracted: true }));
    await expect(runRomWeaverJson(command("extract"))).resolves.toEqual(success({ extracted: true }));
  });
});
