import * as wasiShim from "@bjorn3/browser_wasi_shim";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FileSystemDirectoryHandleLike } from "../../src/wasm/browser-opfs-runtime-types.ts";
import {
  OPFS_PROXY_GLOBAL_POISONED_INDEX,
  createOpfsProxyChannel,
  attachOpfsProxyChannel,
} from "../../src/wasm/browser-opfs-proxy-channel.ts";
import { OpfsProxyClient, OpfsProxyError } from "../../src/wasm/browser-opfs-proxy-client.ts";
import { BrowserProxyRandomAccessFile } from "../../src/wasm/browser-opfs-proxy-file.ts";
import { WasiRandomAccessFileInode } from "../../src/wasm/browser-opfs-wasi-file-inode.ts";

type FdBuildArgs = {
  cwdMountPath: string;
  knownInputPaths: string[];
  mountHandles: Record<string, unknown>;
  runtimeMounts: string[];
  runCloseables: unknown[];
  stderrLineHandler?: (line: string) => void;
  stdin: string;
  stdoutLineHandler?: (line: string) => void;
  syncAccessMode?: string;
  virtualFiles: { path: string; useProxyHandle?: boolean }[];
  virtualOnlyMounts: boolean;
  writableRoots: string[];
};

type SpawnerArgs = {
  envList: string[];
  runtime: Record<string, unknown>;
  threadWorkerPool: unknown;
  threadWorkerUrl?: string | URL;
  wasiArgs: string[];
};

const harness = vi.hoisted(() => {
  const state = {
    buildFdsCalls: [] as FdBuildArgs[],
    buildFdsError: null as Error | null,
    closeables: [] as { close(): void }[],
    fds: [] as wasiShim.Fd[],
    mounts: [] as { finishRun(): void }[],
    onStart: null as (() => void) | null,
    proxyClient: null as OpfsProxyClient | null,
    guestStderr: "",
    guestStdout: "",
    mountCache: null as ReturnType<
      typeof import("../../src/wasm/browser-opfs-mounts.ts").createBrowserOpfsMountCache
    > | null,
    poolError: null as Error | null,
    poolDisposed: 0,
    proxyRegistered: [] as string[],
    proxyStopped: 0,
    proxyUnregistered: [] as string[],
    runScratchCleanups: [] as { runId: string; workGuestPath: string }[],
    runScratchError: null as Error | null,
    spawnerArgs: [] as SpawnerArgs[],
    spawnerDrains: 0,
    spawnerReadyError: null as Error | null,
    spawnerWaitError: null as Error | null,
    startError: null as Error | null,
    startExitCode: 0,
    threadFailure: null as Error | null,
    threadsRunning: false,
  };
  return state;
});

vi.mock("../../src/wasm/browser-opfs-mounts.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/wasm/browser-opfs-mounts.ts")>();
  return {
    ...actual,
    createBrowserOpfsMountCache: () => {
      harness.mountCache = actual.createBrowserOpfsMountCache();
      return harness.mountCache;
    },
    buildBrowserOpfsWasiFds: vi.fn(async (args: FdBuildArgs) => {
      harness.buildFdsCalls.push(args);
      if (harness.buildFdsError) throw harness.buildFdsError;
      args.runCloseables.push(...harness.closeables);
      const encoder = new TextEncoder();
      const stdoutChunks: Uint8Array[] = [];
      const stderrChunks: Uint8Array[] = [];
      return {
        fds: harness.fds,
        mounts: harness.mounts,
        stderrChunks,
        stderrCollector: {
          flush() {
            if (!harness.guestStderr) return;
            stderrChunks.push(encoder.encode(harness.guestStderr));
            for (const line of harness.guestStderr.split("\n")) {
              if (line) args.stderrLineHandler?.(line);
            }
          },
        },
        stdoutChunks,
        stdoutCollector: {
          flush() {
            if (!harness.guestStdout) return;
            stdoutChunks.push(encoder.encode(harness.guestStdout));
            for (const line of harness.guestStdout.split("\n")) {
              if (line) args.stdoutLineHandler?.(line);
            }
          },
        },
      };
    }),
  };
});

vi.mock("../../src/wasm/browser-opfs-proxy-runtime.ts", () => ({
  startOpfsProxyRuntime: vi.fn(async () => ({
    client: harness.proxyClient,
    registerBlobSource: (path: string) => harness.proxyRegistered.push(path),
    setTrace: vi.fn(),
    stop: async () => {
      harness.proxyStopped += 1;
    },
    transfer: { globalControl: null },
    unregisterBlobSource: (path: string) => harness.proxyUnregistered.push(path),
  })),
}));

vi.mock("../../src/workers/protocol/browser-opfs-worker-client.ts", () => ({
  requestBrowserOpfsStorage: vi.fn(async (request: { action: string }) => {
    if (request.action === "list-metadata" && harness.runScratchError) throw harness.runScratchError;
    return { success: true, entries: [] };
  }),
}));

vi.mock("../../src/wasm/browser-opfs-run-cleanup.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/wasm/browser-opfs-run-cleanup.ts")>();
  return {
    ...actual,
    cleanupBrowserOpfsRunScratch: vi.fn(async (args: Parameters<typeof actual.cleanupBrowserOpfsRunScratch>[0]) => {
      const runId = [...args.runIds][0];
      if (!runId) throw new Error("the runner must register a scratch run id");
      harness.runScratchCleanups.push({ runId, workGuestPath: args.workGuestPath });
      await actual.cleanupBrowserOpfsRunScratch(args);
    }),
  };
});

vi.mock("../../src/wasm/browser-wasi-thread-pool.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/wasm/browser-wasi-thread-pool.ts")>();
  return {
    ...actual,
    createBrowserWasiThreadSpawner: vi.fn((args: SpawnerArgs) => {
      harness.spawnerArgs.push(args);
      return {
        hasRunningWorkers: () => harness.threadsRunning,
        get ready() {
          return harness.spawnerReadyError ? Promise.reject(harness.spawnerReadyError) : Promise.resolve();
        },
        spawn: vi.fn(() => 0),
        waitForWorkers: vi.fn(async () => {
          harness.spawnerDrains += 1;
          if (harness.spawnerWaitError) throw harness.spawnerWaitError;
        }),
      };
    }),
    createBrowserWasiThreadWorkerPool: vi.fn(() => ({
      dispose: async () => {
        harness.poolDisposed += 1;
        if (harness.poolError) throw harness.poolError;
      },
    })),
    throwWithThreadFailure: vi.fn(async (error: unknown) => {
      throw harness.threadFailure ?? error;
    }),
  };
});

const { createRomWeaverBrowserOpfs } = await import("../../src/wasm/browser-opfs-runner.ts");
const { buildBrowserOpfsWasiFds } = await import("../../src/wasm/browser-opfs-mounts.ts");
const { startOpfsProxyRuntime } = await import("../../src/wasm/browser-opfs-proxy-runtime.ts");
const { createBrowserWasiThreadWorkerPool } = await import("../../src/wasm/browser-wasi-thread-pool.ts");
const { countThreadWorkerCreated } = await import("../../src/wasm/browser-wasi-thread-census.ts");

/** The smallest byte sequence WebAssembly.compile accepts: the magic number plus version. */
const EMPTY_WASM = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

const THREADED_IMPORTS: WebAssembly.ModuleImportDescriptor[] = [
  { kind: "memory", module: "env", name: "memory" },
  { kind: "function", module: "wasi", name: "thread-spawn" },
];

let wasmModule: WebAssembly.Module;
let removedProbeNames: string[];
let rootEntries: [string, { kind: string }][];

function makeRootHandle(): FileSystemDirectoryHandleLike & { resolve: (handle: unknown) => Promise<string[] | null> } {
  return {
    entries: async function* entries() {
      yield* rootEntries;
    },
    getDirectoryHandle: async () => ({}),
    getFileHandle: async () => ({
      createSyncAccessHandle: async () => ({
        close: () => undefined,
        flush: () => undefined,
        write: () => 2,
      }),
    }),
    kind: "directory",
    removeEntry: async (name: string) => {
      removedProbeNames.push(name);
    },
    resolve: async () => [],
  };
}

function resetHarness() {
  harness.buildFdsCalls.length = 0;
  harness.buildFdsError = null;
  harness.closeables = [];
  harness.fds = [];
  harness.mounts = [];
  harness.onStart = null;
  harness.proxyClient = new OpfsProxyClient(createOpfsProxyChannel(1));
  vi.spyOn(harness.proxyClient, "handleStats").mockReturnValue({ live: 1, opened: 4, peak: 2 });
  harness.guestStderr = "";
  harness.guestStdout = "";
  harness.poolError = null;
  harness.poolDisposed = 0;
  harness.proxyRegistered.length = 0;
  harness.proxyStopped = 0;
  harness.proxyUnregistered.length = 0;
  harness.runScratchCleanups.length = 0;
  harness.runScratchError = null;
  harness.spawnerArgs.length = 0;
  harness.spawnerDrains = 0;
  harness.spawnerReadyError = null;
  harness.spawnerWaitError = null;
  harness.startError = null;
  harness.startExitCode = 0;
  harness.threadFailure = null;
  harness.threadsRunning = false;
}

let instantiatedImports: WebAssembly.Imports | null = null;

beforeEach(async () => {
  resetHarness();
  vi.clearAllMocks();
  removedProbeNames = [];
  rootEntries = [];
  instantiatedImports = null;
  wasmModule = await WebAssembly.compile(EMPTY_WASM);

  vi.stubGlobal("self", globalThis);
  vi.stubGlobal("FileSystemSyncAccessHandle", class {});
  vi.stubGlobal("navigator", { hardwareConcurrency: 4, storage: { getDirectory: async () => makeRootHandle() } });

  vi.spyOn(WebAssembly.Module, "imports").mockReturnValue([]);
  vi.spyOn(WebAssembly, "instantiate").mockImplementation((async (_module: unknown, imports: WebAssembly.Imports) => {
    instantiatedImports = imports;
    return {
      exports: {
        _start: () => {
          harness.onStart?.();
          if (harness.startError) throw harness.startError;
          if (harness.startExitCode !== 0) throw new wasiShim.WASIProcExit(harness.startExitCode);
        },
        memory: new WebAssembly.Memory({ initial: 1 }),
      },
    };
  }) as unknown as typeof WebAssembly.instantiate);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const compressCommand = (args: Record<string, unknown> = {}) => ({
  args: { input: "/work/game.iso", ...args },
  type: "compress" as const,
});

const createRunner = (options: Record<string, unknown> = {}) =>
  createRomWeaverBrowserOpfs({ module: wasmModule, ...options });

describe("createRomWeaverBrowserOpfs runner shape", () => {
  it("exposes the normalized guest paths, mounts and threading flags", async () => {
    const runner = await createRunner();

    expect(runner.mode).toBe("browser-opfs");
    expect(runner.fs).toBeNull();
    expect(runner.workGuestPath).toBe("/work");
    expect(runner.opfsGuestPath).toBe("/work");
    expect(runner.runtimeMounts).toEqual(["/work"]);
    expect(runner.writableRoots).toEqual(["/work"]);
    expect(runner.threaded).toBe(false);
    expect(runner.wasmUrl).toBeNull();
    expect(startOpfsProxyRuntime).toHaveBeenCalledTimes(1);
  });

  it("honours the deprecated opfsGuestPath alias and extra runtime mounts", async () => {
    const runner = await createRunner({
      mountHandles: { "/cache": makeRootHandle() },
      opfsGuestPath: "/staging",
      runtimeMounts: ["/staging", "/cache"],
    });

    expect(runner.workGuestPath).toBe("/staging");
    expect(runner.runtimeMounts).toEqual(["/staging", "/cache"]);
  });

  it("removes stale writable probes and its own probe, leaving fresh probes alone", async () => {
    const stale = `.rw-probe-${Date.now() - 120_000}-stale`;
    rootEntries = [
      [stale, { kind: "file" }],
      [`.rw-probe-${Date.now()}-fresh`, { kind: "file" }],
      [".rw-probe-dir", { kind: "directory" }],
      ["rom.iso", { kind: "file" }],
    ];
    await createRunner();

    expect(removedProbeNames).toHaveLength(2);
    expect(removedProbeNames[0]).toBe(stale);
    expect(removedProbeNames[1]?.startsWith(".rw-probe-")).toBe(true);
    expect(removedProbeNames[1]).not.toBe(stale);
  });

  it("rejects a non-directory opfsHandle", async () => {
    await expect(createRunner({ opfsHandle: { kind: "file" } })).rejects.toThrow(
      "opfsHandle must be a FileSystemDirectoryHandle",
    );
  });

  it("refuses a threaded module without cross-origin isolation", async () => {
    vi.spyOn(WebAssembly.Module, "imports").mockReturnValue(THREADED_IMPORTS);
    await expect(createRunner()).rejects.toThrow(/threaded wasm requires SharedArrayBuffer/);
  });

  it.each(["mount", "pool"])("stops the pool and proxy after %s disposal fails", async (failure) => {
    vi.stubGlobal("crossOriginIsolated", true);
    vi.spyOn(WebAssembly.Module, "imports").mockReturnValue(THREADED_IMPORTS);
    const runner = await createRunner();
    const primary = new Error(`${failure} disposal failed`);
    const mountCache = harness.mountCache;
    if (!mountCache) throw new Error("fixture mount cache was not created");
    if (failure === "mount") vi.spyOn(mountCache, "dispose").mockRejectedValueOnce(primary);
    harness.poolError = failure === "pool" ? primary : new Error("secondary pool failure");
    await expect(runner.dispose()).rejects.toBe(primary);
    expect(harness.poolDisposed).toBe(1);
    expect(harness.proxyStopped).toBe(1);
  });

  it("disposes the mount cache, thread pool and proxy runtime", async () => {
    vi.stubGlobal("crossOriginIsolated", true);
    vi.spyOn(WebAssembly.Module, "imports").mockReturnValue(THREADED_IMPORTS);
    const runner = await createRunner();
    expect(runner.threaded).toBe(true);

    await runner.dispose();
    expect(harness.poolDisposed).toBe(1);
    expect(harness.proxyStopped).toBe(1);
  });
});

describe("createRomWeaverBrowserOpfs run", () => {
  it.each([false, true])(
    "fails after an ignored close-time publish error from another client=%s",
    async (otherClient) => {
      const channel = createOpfsProxyChannel(1);
      harness.proxyClient = new OpfsProxyClient(channel);
      const writerClient = otherClient
        ? new OpfsProxyClient(attachOpfsProxyChannel(channel.transfer))
        : harness.proxyClient;
      vi.spyOn(writerClient, "open").mockReturnValue(1);
      vi.spyOn(writerClient, "close").mockImplementation(() => undefined);
      const write = vi.spyOn(writerClient, "write").mockImplementation(() => {
        throw new OpfsProxyError("proxy timeout publishing /work/out.bin", wasiShim.wasi.ERRNO_IO);
      });
      const file = new BrowserProxyRandomAccessFile(writerClient, "/work/out.bin", { writable: true });
      const inode = new WasiRandomAccessFileInode(file);
      const fd = inode.path_open(0, wasiShim.wasi.RIGHTS_FD_WRITE, 0).fd_obj;
      if (!fd) throw new Error("fixture descriptor must open");
      harness.fds = [fd];
      let closeErrno: unknown;
      harness.onStart = () => {
        fd.fd_write(new Uint8Array([1, 2, 3]));
        const imports = instantiatedImports?.wasi_snapshot_preview1 as { fd_close(fd: number): number };
        closeErrno = imports.fd_close(0);
      };
      const runner = await createRunner();
      try {
        const result = await runner.run(compressCommand());
        expect(closeErrno).toBe(wasiShim.wasi.ERRNO_IO);
        expect(result.ok).toBe(false);
        expect(result.exitCode).toBe(1);
        expect((result.error as Error).message).toMatch(/publish.*writes.*errno=29/);
        harness.onStart = null;
        harness.fds = [];
        expect((await runner.run(compressCommand())).ok).toBe(true);
      } finally {
        write.mockImplementation((_id, _offset, bytes) => bytes.length);
        file.close();
        await runner.dispose();
      }
    },
  );

  it("returns teardown write failures as a failed result and still cleans scratch", async () => {
    harness.closeables = [
      {
        close() {
          throw new OpfsProxyError("quota exceeded at teardown", 51);
        },
      },
    ];
    const runner = await createRunner();
    const result = await runner.run(compressCommand());
    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(1);
    expect((result.error as Error).message).toBe("quota exceeded at teardown");
    expect(harness.runScratchCleanups).toHaveLength(1);
    await runner.dispose();
  });

  describe("save commands", () => {
    const listGames = { args: { args: {}, type: "list-games" as const }, type: "save" as const };
    const instantiatedModules = () => vi.mocked(WebAssembly.instantiate).mock.calls.map(([module]) => module);

    it("run in the save module, and other commands in the app module", async () => {
      const saveModule = await WebAssembly.compile(EMPTY_WASM);
      const runner = await createRunner();
      const trace: string[] = [];
      const options = { onTraceNonJsonLine: (line: string) => trace.push(line), saveModule, saveWasmUrl: "/save.wasm" };
      await runner.run(listGames, options);
      await runner.run(compressCommand(), options);
      expect(instantiatedModules()).toEqual([saveModule, wasmModule]);
      expect(instantiatedModules()[0]).toBe(saveModule);
      expect(harness.spawnerArgs.map((args) => args.wasmModule === saveModule)).toEqual([true, false]);
      expect(trace.find((line) => line.includes("run start"))).toContain("wasm=save.wasm");
    });

    it("compile the package's save module once when the page brings none, and retry a failed download", async () => {
      const fetchWasm = vi.fn(async () => new Response(EMPTY_WASM));
      fetchWasm.mockRejectedValueOnce(new TypeError("offline"));
      vi.stubGlobal("fetch", fetchWasm);
      const runner = await createRunner();
      expect(await runner.run(listGames)).toMatchObject({ error: new TypeError("offline"), ok: false });
      expect(await runner.run(listGames)).toMatchObject({ ok: true });
      expect(await runner.run(listGames)).toMatchObject({ ok: true });
      expect(fetchWasm).toHaveBeenCalledTimes(2);
      expect(fetchWasm).toHaveBeenLastCalledWith(expect.stringMatching(/rom-weaver-save\.wasm$/));
    });
  });

  it("leaves the rayon globals unset on a non-threaded run", async () => {
    const runner = await createRunner();
    await runner.run(compressCommand());

    expect(harness.spawnerArgs[0]?.envList.some((entry) => entry.startsWith("RAYON_"))).toBe(false);
  });

  it("returns the guest exit code, decoded streams and the normalized request", async () => {
    harness.guestStdout = "hello\n";
    harness.guestStderr = "warn\n";
    const runner = await createRunner();

    const result = await runner.run(compressCommand());

    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("hello\n");
    expect(result.stderr).toBe("warn\n");
    expect(result.command).toEqual({ args: { input: "/work/game.iso", threads: 4 }, type: "compress" });
    expect(harness.runScratchCleanups).toHaveLength(1);
    expect(harness.runScratchCleanups[0]?.workGuestPath).toBe("/work");
  });

  it("reports a non-zero guest exit as not ok", async () => {
    harness.startExitCode = 3;
    const runner = await createRunner();

    const result = await runner.run(compressCommand());
    expect(result.exitCode).toBe(3);
    expect(result.ok).toBe(false);
  });

  describe("proxy poison", () => {
    const poisonProxy = () => {
      const channel = createOpfsProxyChannel(1);
      harness.proxyClient = new OpfsProxyClient(channel);
      vi.spyOn(harness.proxyClient, "handleStats").mockReturnValue({ live: 1, opened: 4, peak: 2 });
      Atomics.store(channel.global, OPFS_PROXY_GLOBAL_POISONED_INDEX, 1);
      expect(harness.proxyClient.isPoisoned()).toBe(true);
    };

    it("reports the bare poison error with the original failure as cause", async () => {
      poisonProxy();
      const original = new Error("wasm trap");
      harness.startError = original;
      const runner = await createRunner();

      const result = await runner.run(compressCommand());

      expect(result.ok).toBe(false);
      expect((result.error as Error).message).toBe("OPFS proxy is poisoned");
      expect((result.error as Error).cause).toBe(original);
    });

    it("leaves the failure unchanged when the proxy is healthy", async () => {
      const original = new Error("wasm trap");
      harness.startError = original;
      const runner = await createRunner();

      const result = await runner.run(compressCommand());

      expect(result.error).toBe(original);
    });

    it("leaves a successful run untouched even when the proxy flag is set", async () => {
      poisonProxy();
      const runner = await createRunner();

      const result = await runner.run(compressCommand());

      expect(result.ok).toBe(true);
      expect(result).not.toHaveProperty("error");
    });

    it("reports the bare poison error for a non-zero exit with no recorded failure", async () => {
      poisonProxy();
      harness.startExitCode = 5;
      const runner = await createRunner();

      const result = await runner.run(compressCommand());

      expect(result.ok).toBe(false);
      expect(result.exitCode).toBe(5);
      expect((result.error as Error).message).toBe("OPFS proxy is poisoned");
      expect((result.error as Error).cause).toBeUndefined();
    });

    it("keeps a non-zero exit without an error when the proxy is healthy", async () => {
      harness.startExitCode = 5;
      const runner = await createRunner();

      const result = await runner.run(compressCommand());

      expect(result.ok).toBe(false);
      expect(result).not.toHaveProperty("error");
    });
  });

  it("feeds the request to the guest on stdin as one JSON line", async () => {
    const runner = await createRunner();
    await runner.run({ args: { input: "/work/a.iso", size: 9_007_199_254_740_991n }, type: "probe" });

    const stdin = harness.buildFdsCalls[0]?.stdin ?? "";
    expect(stdin.endsWith("\n")).toBe(true);
    expect(JSON.parse(stdin)).toEqual({
      command: { args: { input: "/work/a.iso", size: 9_007_199_254_740_991 }, type: "probe" },
      output: {},
    });
  });

  it("rejects a request bigint that cannot round-trip through JSON", async () => {
    const runner = await createRunner();
    await expect(
      runner.run({ args: { input: "/work/a.iso", size: 9_007_199_254_740_993n }, type: "probe" }),
    ).rejects.toThrow("rom-weaver run request bigint values must fit in a JSON-safe number");
  });

  it("captures the failure as a result instead of throwing when the guest traps", async () => {
    harness.startError = new Error("wasm trap");
    const traceLines: string[] = [];
    const runner = await createRunner();

    const result = await runner.run(compressCommand(), { onTraceNonJsonLine: (line) => traceLines.push(line) });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(1);
    expect(result.error).toBeInstanceOf(Error);
    expect(traceLines.some((line) => line.includes("wasi.start threw"))).toBe(true);
    expect(traceLines.some((line) => line.includes("[browser-opfs] run failed"))).toBe(true);
  });

  it("replaces an opaque trap with the worker-side thread failure", async () => {
    harness.startError = new Error("unreachable");
    harness.threadFailure = new Error("thread 3 crashed");
    const runner = await createRunner();

    const result = await runner.run(compressCommand());
    expect((result.error as Error).message).toBe("thread 3 crashed");
  });

  it("reports an engine trap at once when threads still run, since draining them would block", async () => {
    harness.startError = new Error("unreachable");
    const runner = await createRunner();
    const onEngineCrash = vi.fn();

    await runner.run(compressCommand(), { onEngineCrash });
    expect(onEngineCrash).not.toHaveBeenCalled();

    harness.threadsRunning = true;
    await runner.run(compressCommand(), { onEngineCrash });
    expect(onEngineCrash).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: "rom-weaver engine crashed: unreachable" }),
    );
  });

  it("drains the thread spawner and rethrows when the fd build fails", async () => {
    harness.buildFdsError = new Error("mount build failed");
    const runner = await createRunner();

    await expect(runner.run(compressCommand())).rejects.toThrow("mount build failed");
    expect(harness.spawnerDrains).toBe(1);
  });

  it.each([new Error("scratch listing failed"), new DOMException("entry vanished", "NotFoundError")])(
    "reports scratch cleanup failure out-of-band without failing the guest: %s",
    async (error) => {
      harness.runScratchError = error;
      const traceLines: string[] = [];
      const runner = await createRunner();

      const result = await runner.run(compressCommand(), { onTraceNonJsonLine: (line) => traceLines.push(line) });

      expect(result.ok).toBe(true);
      expect(result.exitCode).toBe(0);
      expect(result.error).toBeUndefined();
      expect(result).toHaveProperty("scratchCleanupFailed", true);
      expect(traceLines.some((line) => line.includes("run scratch cleanup failed"))).toBe(true);
    },
  );

  it("preserves the guest failure when scratch cleanup also fails", async () => {
    harness.startError = new Error("wasm trap");
    harness.runScratchError = new Error("scratch listing failed");
    const runner = await createRunner();

    const result = await runner.runJson(compressCommand());

    expect(result.ok).toBe(false);
    expect(result.error).toBe(harness.startError);
    expect(result).toHaveProperty("scratchCleanupFailed", true);
  });

  it("preserves a non-zero guest exit code when scratch cleanup also fails", async () => {
    harness.startExitCode = 3;
    harness.runScratchError = new DOMException("entry vanished", "NotFoundError");
    const runner = await createRunner();

    const result = await runner.runJson(compressCommand());

    expect(result).toMatchObject({ ok: false, exitCode: 3, scratchCleanupFailed: true });
    expect(result.error).toBeUndefined();
  });

  it("reports pre-run invalidation failures as ok:false", async () => {
    const runner = await createRunner();
    const primary = new Error("cached mount close failed");
    const mountCache = harness.mountCache;
    if (!mountCache) throw new Error("fixture mount cache was not created");
    vi.spyOn(mountCache, "invalidateMountPaths").mockRejectedValueOnce(primary);
    const result = await runner.run(compressCommand(), { invalidateMountCacheBeforeRun: true });
    expect(result).toMatchObject({ ok: false, exitCode: 1, error: primary, stdout: "", stderr: "" });
    expect(harness.buildFdsCalls).toHaveLength(0);
    expect(WebAssembly.instantiate).not.toHaveBeenCalled();
    await runner.dispose();
  });

  it("invalidates the mount cache before the run only when asked", async () => {
    const traceLines: string[] = [];
    const runner = await createRunner();

    await runner.run(compressCommand(), { onTraceNonJsonLine: (line) => traceLines.push(line) });
    expect(traceLines.some((line) => line.includes("invalidate mount cache before run start"))).toBe(false);

    traceLines.length = 0;
    await runner.run(compressCommand(), {
      invalidateMountCacheBeforeRun: true,
      onTraceNonJsonLine: (line) => traceLines.push(line),
    });
    expect(traceLines.some((line) => line.includes("invalidate mount cache before run start"))).toBe(true);
    expect(traceLines.some((line) => line.includes("invalidate mount cache before run done"))).toBe(true);
  });

  it("emits the per-op timing and resource lines after teardown", async () => {
    const traceLines: string[] = [];
    const runner = await createRunner();
    await runner.run(compressCommand(), {
      onTraceNonJsonLine: (line) => traceLines.push(line),
      stagingMs: 12.5,
    });

    const timings = traceLines.find((line) => line.startsWith("[perf] command timings"));
    expect(timings).toContain("threads=4");
    expect(timings).toContain("exitCode=0");
    expect(timings).toContain("stagingMs=12.5");
    expect(timings).toContain("succeeded=true");
    expect(traceLines.some((line) => line.includes("[perf] opfs proxy handles live=1 peak=2 opened=4"))).toBe(true);
    expect(traceLines.some((line) => line.includes("[perf] thread workers created=n/a total=n/a"))).toBe(true);
  });

  it("reports n/a timings when the run never reached wasi.start", async () => {
    harness.spawnerReadyError = new Error("no worker");
    const traceLines: string[] = [];
    const runner = await createRunner();
    await runner.run(compressCommand(), { onTraceNonJsonLine: (line) => traceLines.push(line) });

    const timings = traceLines.find((line) => line.startsWith("[perf] command timings"));
    expect(timings).toContain("setupMs=n/a computeMs=n/a teardownMs=n/a");
    expect(timings).toContain("succeeded=false");
  });
});

describe("createRomWeaverBrowserOpfs run settings", () => {
  it("merges create-time and per-run known input paths, virtual files and mount handles", async () => {
    const runMount = makeRootHandle();
    const runner = await createRunner({
      knownInputPaths: ["/work/base.bin"],
      virtualFiles: [{ path: "/work/base.iso", source: new Uint8Array([1, 2]) }],
    });

    await runner.run(compressCommand(), {
      knownInputPaths: ["/work/run.bin"],
      mountHandles: { "/extra": runMount },
      virtualFiles: [{ path: "/work/run.iso", source: new Uint8Array([3]) }],
      virtualOnlyMounts: true,
    });

    const call = harness.buildFdsCalls[0];
    expect(call?.knownInputPaths).toEqual(["/work/base.bin", "/work/run.bin"]);
    expect(call?.virtualFiles.map((file) => file.path)).toEqual(["/work/base.iso", "/work/run.iso"]);
    expect(call?.mountHandles["/extra"]).toBe(runMount);
    expect(call?.virtualOnlyMounts).toBe(true);
  });

  it("registers proxy-handle Blob inputs for the run and unregisters them at teardown", async () => {
    const runner = await createRunner();
    await runner.run(compressCommand(), {
      virtualFiles: [
        { path: "/work/proxy.iso", source: new Blob([new Uint8Array([1, 2, 3])]), useProxyHandle: true },
        { path: "/work/direct.iso", source: new Uint8Array([4]) },
      ],
    });

    expect(harness.proxyRegistered).toEqual(["/work/proxy.iso"]);
    expect(harness.proxyUnregistered).toEqual(["/work/proxy.iso"]);
  });

  it("resolves the sync access mode from the run, then the runner, then the threading default", async () => {
    const plain = await createRunner();
    await plain.run(compressCommand());
    expect(harness.buildFdsCalls[0]?.syncAccessMode).toBeUndefined();

    await plain.run(compressCommand(), { syncAccessMode: "read-only" });
    expect(harness.buildFdsCalls[1]?.syncAccessMode).toBe("read-only");

    const configured = await createRunner({ syncAccessMode: "readwrite" });
    await configured.run(compressCommand());
    expect(harness.buildFdsCalls[2]?.syncAccessMode).toBe("readwrite");

    vi.stubGlobal("crossOriginIsolated", true);
    vi.spyOn(WebAssembly.Module, "imports").mockReturnValue(THREADED_IMPORTS);
    const threaded = await createRunner();
    await threaded.run(compressCommand());
    expect(harness.buildFdsCalls[3]?.syncAccessMode).toBe("readwrite-unsafe");
  });

  it("widens the writable roots with per-run writable directories", async () => {
    const runner = await createRunner({ writableDirectories: ["/work/out"] });
    await runner.run(compressCommand(), { writableDirectories: ["/work/tmp"] });

    expect(harness.buildFdsCalls[0]?.writableRoots).toEqual(["/work", "/work/out", "/work/tmp"]);
  });

  it("clamps and defaults the requested thread budget", async () => {
    const runner = await createRunner({ defaultThreads: 6 });

    await runner.run(compressCommand());
    expect(harness.buildFdsCalls[0]?.stdin).toContain('"threads":6');

    await runner.run(compressCommand({ threads: 512 }));
    expect(harness.buildFdsCalls[1]?.stdin).toContain('"threads":64');

    await runner.run(compressCommand(), { defaultThreads: "off" });
    expect(harness.buildFdsCalls[2]?.stdin).not.toContain("threads");
  });
});

describe("createRomWeaverBrowserOpfs threaded runs", () => {
  beforeEach(() => {
    vi.stubGlobal("crossOriginIsolated", true);
    vi.spyOn(WebAssembly.Module, "imports").mockReturnValue(THREADED_IMPORTS);
  });

  it("passes the granted memory maximum to the engine and reports peak memory after teardown", async () => {
    const pageBytes = 64 * 1024;
    const traceLines: string[] = [];
    const runner = await createRunner({ sharedMemoryInitialPages: 2, sharedMemoryMaximumPages: 16 });
    await runner.run(compressCommand({ threads: 2 }), { onTraceNonJsonLine: (line) => traceLines.push(line) });

    expect(harness.spawnerArgs[0]?.envList).toContain(`ROM_WEAVER_MEMORY_LIMIT_BYTES=${16 * pageBytes}`);
    expect(traceLines).toContain(`[perf] wasm memory peakBytes=${2 * pageBytes} maximumBytes=${16 * pageBytes}`);
  });

  it("wires the thread-spawn import and a shared memory into the instance", async () => {
    const runner = await createRunner({ sharedMemoryInitialPages: 2 });
    await runner.run(compressCommand({ threads: 2 }));

    const wasiImports = instantiatedImports?.wasi as Record<string, unknown> | undefined;
    expect(typeof wasiImports?.["thread-spawn"]).toBe("function");
    const envImports = instantiatedImports?.env as Record<string, unknown> | undefined;
    expect(envImports?.memory).toBeInstanceOf(WebAssembly.Memory);
  });

  it("derives the rayon globals from the requested thread count and never overrides an explicit value", async () => {
    const runner = await createRunner();

    await runner.run(compressCommand({ threads: 3 }));
    expect(harness.spawnerArgs[0]?.envList).toContain("RAYON_NUM_THREADS=3");
    expect(harness.spawnerArgs[0]?.envList).toContain("RAYON_RS_NUM_CPUS=3");

    await runner.run(compressCommand({ threads: 32 }));
    expect(harness.spawnerArgs[1]?.envList).toContain("RAYON_NUM_THREADS=8");

    await runner.run(compressCommand({ threads: 3 }), { env: { RAYON_NUM_THREADS: "1" } });
    expect(harness.spawnerArgs[2]?.envList).toContain("RAYON_NUM_THREADS=1");
    expect(harness.spawnerArgs[2]?.envList.some((entry) => entry.startsWith("RAYON_RS_NUM_CPUS="))).toBe(false);
  });

  it("still drains the spawner when waiting for its workers fails", async () => {
    harness.spawnerWaitError = new Error("worker never acked");
    const runner = await createRunner();

    const result = await runner.run(compressCommand({ threads: 2 }));
    expect(result.ok).toBe(false);
    expect(harness.spawnerDrains).toBeGreaterThanOrEqual(1);
  });
});

describe("createRomWeaverBrowserOpfs runJson", () => {
  it("parses stdout JSON lines into events and non-JSON lines separately", async () => {
    harness.guestStdout = '{"kind":"progress"}\nplain stdout line\n';
    harness.guestStderr = '{"kind":"trace-event"}\nplain trace line\n';
    const events: unknown[] = [];
    const runner = await createRunner();

    const result = await runner.runJson(compressCommand(), { onEvent: (event) => events.push(event) });

    expect(result.events).toEqual([{ kind: "progress" }]);
    expect(result.nonJsonLines).toEqual(["plain stdout line"]);
    expect(result.traceEvents).toEqual([{ kind: "trace-event" }]);
    expect(result.traceNonJsonLines).toEqual(["plain trace line"]);
    expect(events).toEqual([{ kind: "progress" }]);
    expect(result.ok).toBe(true);
  });

  it("forces json output on the request it hands the guest", async () => {
    const runner = await createRunner();
    await runner.runJson(compressCommand());

    expect(JSON.parse(harness.buildFdsCalls[0]?.stdin ?? "{}")).toMatchObject({ output: { json: true } });
  });

  it("forwards the run output overrides", async () => {
    const runner = await createRunner();
    await runner.run(compressCommand(), {
      dep_trace: true,
      interactiveSelectionEnabled: true,
      log_level: "debug",
      progress: false,
    });

    expect(JSON.parse(harness.buildFdsCalls[0]?.stdin ?? "{}").output).toEqual({
      dep_trace: true,
      interactive_selection_enabled: true,
      log_level: "debug",
      progress: false,
    });
  });

  it("lets the snake_case interactive_selection_enabled override win", async () => {
    const runner = await createRunner();
    await runner.run(compressCommand(), {
      interactiveSelectionEnabled: true,
      interactive_selection_enabled: false,
    });

    expect(JSON.parse(harness.buildFdsCalls[0]?.stdin ?? "{}").output).toEqual({
      interactive_selection_enabled: false,
    });
  });
});

describe("createRomWeaverBrowserOpfs fd build inputs", () => {
  it("passes the work mount as the guest cwd and the runtime mount list", async () => {
    const runner = await createRunner({ workGuestPath: "/data" });
    await runner.run(compressCommand());

    expect(buildBrowserOpfsWasiFds).toHaveBeenCalledTimes(1);
    expect(harness.buildFdsCalls[0]?.cwdMountPath).toBe("/data");
    expect(harness.buildFdsCalls[0]?.runtimeMounts).toEqual(["/data"]);
  });
});

describe("createRomWeaverBrowserOpfs start-up", () => {
  const MEMORY_IMPORT = THREADED_IMPORTS.slice(0, 1);
  const SPAWN_IMPORT = THREADED_IMPORTS.slice(1);

  it("tells the proxy and the threads where each mount sits under the storage root", async () => {
    const work = makeRootHandle();
    const cache = makeRootHandle();
    const outside = makeRootHandle();
    const root = {
      ...makeRootHandle(),
      resolve: async (handle: unknown) => (handle === work ? ["app", "work"] : handle === cache ? ["cache"] : null),
    };
    vi.stubGlobal("navigator", { hardwareConcurrency: 4, storage: { getDirectory: async () => root } });
    const shutdownControl = new SharedArrayBuffer(4);
    const runner = await createRunner({
      __shutdownControl: shutdownControl,
      mountHandles: { "/cache": cache, "/outside": outside },
      opfsHandle: work,
      opfsProxyWorkerUrl: "https://app.test/proxy.js",
      runtimeMounts: ["/work", "/cache", "/outside", "/unmounted"],
      syncAccessMode: "readwrite",
      writableDirectories: ["/cache/out"],
    });
    const writableRoots = ["/cache/out", "/work"];

    expect(startOpfsProxyRuntime).toHaveBeenCalledExactlyOnceWith({
      mounts: [
        { mountPath: "/work", rootRelativeParts: ["app", "work"], writableRoots },
        { mountPath: "/cache", rootRelativeParts: ["cache"], writableRoots },
        { mountPath: "/outside", rootRelativeParts: [], writableRoots },
      ],
      shutdownControl,
      // Eight shells for four threads, plus four spare slots.
      slotCount: 12,
      syncAccessMode: "readwrite",
      workerUrl: "https://app.test/proxy.js",
    });

    await runner.run(compressCommand());
    expect(harness.spawnerArgs[0]?.runtime.mountRootRelativeParts).toEqual({
      "/cache": ["cache"],
      "/outside": [],
      "/work": ["app", "work"],
    });
  });

  it.each([
    [{}, 8],
    [{ defaultThreads: 2 }, 6],
    [{ defaultThreads: "off" }, 8],
  ])("sizes the thread pool and the proxy slots for %o", async (options, poolSize) => {
    vi.stubGlobal("crossOriginIsolated", true);
    vi.spyOn(WebAssembly.Module, "imports").mockReturnValue(THREADED_IMPORTS);
    await createRunner({ ...options, threadWorkerUrl: "https://app.test/thread.js" });

    expect(createBrowserWasiThreadWorkerPool).toHaveBeenCalledExactlyOnceWith({
      initialSize: poolSize,
      threadWorkerUrl: "https://app.test/thread.js",
    });
    expect(vi.mocked(startOpfsProxyRuntime).mock.calls[0]?.[0].slotCount).toBe(poolSize + 4);
  });

  it.each([
    ["shared memory", MEMORY_IMPORT],
    ["thread spawn", SPAWN_IMPORT],
  ])("treats a module that imports only %s as threaded", async (_name, imports) => {
    vi.spyOn(WebAssembly.Module, "imports").mockReturnValue(imports);
    await expect(createRunner()).rejects.toThrow("selected WebAssembly.Module cannot run");
    await expect(createRunner({ wasmUrl: "https://app.test/engine.wasm" })).rejects.toThrow(
      "selected https://app.test/engine.wasm cannot run",
    );
    vi.stubGlobal("crossOriginIsolated", true);
    expect((await createRunner()).threaded).toBe(true);
  });

  it("starts no thread pool for a module that cannot spawn threads", async () => {
    vi.stubGlobal("crossOriginIsolated", true);
    await createRunner();
    vi.spyOn(WebAssembly.Module, "imports").mockReturnValue(MEMORY_IMPORT);
    await createRunner();
    expect(createBrowserWasiThreadWorkerPool).not.toHaveBeenCalled();
  });

  it("names the option when the work path is empty", async () => {
    await expect(createRunner({ workGuestPath: " " })).rejects.toThrow("workGuestPath must be a non-empty string");
  });
});

describe("createRomWeaverBrowserOpfs thread hand-off", () => {
  beforeEach(() => {
    vi.stubGlobal("crossOriginIsolated", true);
    vi.spyOn(WebAssembly.Module, "imports").mockReturnValue(THREADED_IMPORTS);
  });

  it("hands every thread the settings the main run uses", async () => {
    const runner = await createRunner({ debugWasi: true, knownInputPaths: ["/work/a.iso"] });
    await runner.run(compressCommand(), {
      env: { ROM_WEAVER_OPFS_RUN_ID: "run-7" },
      invalidateMountCacheAfterRun: true,
      virtualFiles: [{ path: "/work/v.iso", source: new Uint8Array([1]) }],
    });

    const args = harness.spawnerArgs[0];
    expect(args?.wasiArgs).toEqual(["rom-weaver"]);
    expect(args?.envList).toContain("ROM_WEAVER_OPFS_RUN_ID=run-7");
    expect(harness.runScratchCleanups).toEqual([{ runId: "run-7", workGuestPath: "/work" }]);
    expect(args?.runtime).toMatchObject({
      cwdMountPath: "/work",
      debugWasi: true,
      invalidateMountCacheAfterRun: true,
      invalidateMountCacheBeforeRun: false,
      knownInputPaths: ["/work/a.iso"],
      request: { command: { args: { input: "/work/game.iso", threads: 4 }, type: "compress" } },
      runtimeMounts: ["/work"],
      syncAccessMode: "readwrite-unsafe",
      virtualFiles: [{ path: "/work/v.iso" }],
      virtualOnlyMounts: false,
      writableRoots: ["/work"],
    });
  });

  it("defaults the debug and file settings, and lets a run override the runner", async () => {
    const plain = await createRunner();
    await plain.run(compressCommand());
    expect(harness.spawnerArgs[0]?.runtime).toMatchObject({
      debugWasi: false,
      knownInputPaths: [],
      virtualFiles: [],
      virtualOnlyMounts: false,
    });

    const configured = await createRunner({ debugWasi: true, virtualOnlyMounts: true });
    await configured.run(compressCommand(), { debugWasi: false, virtualOnlyMounts: false });
    expect(harness.spawnerArgs[1]?.runtime).toMatchObject({ debugWasi: false, virtualOnlyMounts: false });
  });

  it("gives every run its own scratch id", async () => {
    const runner = await createRunner();
    await runner.run(compressCommand());
    await runner.run(compressCommand());
    const [first, second] = harness.runScratchCleanups;
    expect(first?.runId).toBeTruthy();
    expect(second?.runId).not.toBe(first?.runId);
  });

  it("uses the shared pool unless the run brings another thread worker script", async () => {
    const runner = await createRunner({ threadWorkerUrl: "https://app.test/thread.js" });
    const pool = vi.mocked(createBrowserWasiThreadWorkerPool).mock.results[0]?.value;
    await runner.run(compressCommand());
    await runner.run(compressCommand(), { threadWorkerUrl: "https://app.test/thread.js" });
    await runner.run(compressCommand(), { threadWorkerUrl: "https://app.test/other.js" });

    expect(harness.spawnerArgs.map((args) => args.threadWorkerPool)).toEqual([pool, pool, null]);
    expect(harness.spawnerArgs.map((args) => args.threadWorkerUrl)).toEqual([
      "https://app.test/thread.js",
      "https://app.test/thread.js",
      "https://app.test/other.js",
    ]);
  });

  it.each([
    [compressCommand(), { defaultThreads: "off" }, 4],
    [compressCommand({ threads: 1 }), {}, 1],
  ])("sets the rayon globals for %o with %o", async (command, options, threads) => {
    const runner = await createRunner();
    await runner.run(command, options as { defaultThreads?: "off" });
    expect(harness.spawnerArgs[0]?.envList).toContain(`RAYON_NUM_THREADS=${threads}`);
  });

  it("keeps an explicit CPU count without adding a thread count", async () => {
    const runner = await createRunner();
    await runner.run(compressCommand(), { env: { RAYON_RS_NUM_CPUS: "2" } });
    expect(harness.spawnerArgs[0]?.envList).toContain("RAYON_RS_NUM_CPUS=2");
    expect(harness.spawnerArgs[0]?.envList.some((entry) => entry.startsWith("RAYON_NUM_THREADS="))).toBe(false);
  });
});

describe("createRomWeaverBrowserOpfs teardown", () => {
  it("fails the run when a mount cannot be closed", async () => {
    const error = new Error("mount close failed");
    harness.mounts = [
      {
        finishRun() {
          throw error;
        },
      },
    ];
    const runner = await createRunner();
    await expect(runner.run(compressCommand())).resolves.toMatchObject({ error, exitCode: 1, ok: false });
  });

  it("drops cached mounts after a failure or on request, and keeps them otherwise", async () => {
    harness.mounts = [{ finishRun: () => undefined }];
    const runner = await createRunner();
    if (!harness.mountCache) throw new Error("fixture mount cache was not created");
    const invalidate = vi.spyOn(harness.mountCache, "invalidateMounts");

    await runner.run(compressCommand());
    expect(invalidate).not.toHaveBeenCalled();

    await runner.run(compressCommand(), { invalidateMountCacheAfterRun: true });
    expect(invalidate).toHaveBeenCalledExactlyOnceWith(harness.mounts);

    harness.startError = new Error("wasm trap");
    await runner.run(compressCommand());
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it("fails the run when its cached mounts cannot be dropped", async () => {
    const runner = await createRunner();
    if (!harness.mountCache) throw new Error("fixture mount cache was not created");
    const error = new Error("cached mount close failed");
    vi.spyOn(harness.mountCache, "invalidateMounts").mockRejectedValueOnce(error);
    const result = await runner.run(compressCommand(), { invalidateMountCacheAfterRun: true });
    expect(result).toMatchObject({ error, exitCode: 1, ok: false });
  });

  it("reports clean scratch after a normal run", async () => {
    const runner = await createRunner();
    expect(await runner.run(compressCommand())).toHaveProperty("scratchCleanupFailed", false);
  });

  it("keeps the engine's error when threads still run and nobody listens for a crash", async () => {
    harness.startError = new Error("unreachable");
    harness.threadsRunning = true;
    const runner = await createRunner();
    expect((await runner.run(compressCommand())).error).toBe(harness.startError);
  });
});

describe("createRomWeaverBrowserOpfs measurements", () => {
  const runTraced = async (runner: Awaited<ReturnType<typeof createRunner>>) => {
    const lines: string[] = [];
    await runner.run(compressCommand(), { onTraceNonJsonLine: (line) => lines.push(line) });
    return lines;
  };

  it("splits a run's time into set-up, engine and teardown", async () => {
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const buildFds = vi.mocked(buildBrowserOpfsWasiFds);
    const build = buildFds.getMockImplementation();
    if (!build) throw new Error("fixture fd build is missing");
    buildFds.mockImplementationOnce(async (args) => {
      now += 30;
      return build(args);
    });
    harness.onStart = () => {
      now += 200;
    };
    harness.closeables = [
      {
        close() {
          now += 7;
        },
      },
    ];

    const lines = await runTraced(await createRunner());
    expect(lines.find((line) => line.startsWith("[perf] command timings"))).toContain(
      "stagingMs=n/a setupMs=30.0 computeMs=200.0 teardownMs=7.0 totalMs=237.0 succeeded=true",
    );
    expect(lines).toContain("[perf] wasi.start returned exitCode=0 computeMs=200.0");
    expect(lines).toContain("[perf] wasi.start start setupMs=30.0");
  });

  it("sends the storage worker's messages to the current run", async () => {
    const runner = await createRunner();
    const proxy = await vi.mocked(startOpfsProxyRuntime).mock.results[0]?.value;
    harness.onStart = () => proxy?.setTrace.mock.lastCall?.[0]("[opfs-proxy] opened game.iso");
    expect(await runTraced(runner)).toContain("[opfs-proxy] opened game.iso");
  });

  it("counts the thread workers this run created apart from the earlier ones", async () => {
    const { transfer } = createOpfsProxyChannel(1);
    const startProxy = vi.mocked(startOpfsProxyRuntime);
    const start = startProxy.getMockImplementation();
    if (!start) throw new Error("fixture proxy runtime is missing");
    startProxy.mockImplementationOnce(async (options) => ({ ...(await start(options)), transfer }));
    const runner = await createRunner();
    for (let created = 0; created < 3; created += 1) countThreadWorkerCreated();
    harness.onStart = () => {
      countThreadWorkerCreated();
      countThreadWorkerCreated();
    };
    expect(await runTraced(runner)).toContain("[perf] thread workers created=2 total=5");
  });
});

describe("createRomWeaverBrowserOpfs request options", () => {
  it("ignores output options of the wrong type", async () => {
    const runner = await createRunner();
    await runner.run(compressCommand(), {
      dep_trace: "yes",
      interactiveSelectionEnabled: 1,
      interactive_selection_enabled: null,
      json: "true",
      progress: 0,
    } as never);
    expect(JSON.parse(harness.buildFdsCalls[0]?.stdin ?? "{}").output).toEqual({});
  });

  it("passes the json option of a plain run", async () => {
    const runner = await createRunner();
    await runner.run(compressCommand(), { json: false });
    expect(JSON.parse(harness.buildFdsCalls[0]?.stdin ?? "{}").output).toEqual({ json: false });
  });

  it("rejects a negative bigint that cannot round-trip through JSON", async () => {
    const runner = await createRunner();
    await expect(
      runner.run({ args: { input: "/work/a.iso", size: -9_007_199_254_740_993n }, type: "probe" }),
    ).rejects.toThrow("must fit in a JSON-safe number");
  });

  it("falls back past a null sync access mode", async () => {
    const runner = await createRunner({ syncAccessMode: "readwrite" });
    await runner.run(compressCommand(), { syncAccessMode: null } as never);
    expect(harness.buildFdsCalls[0]?.syncAccessMode).toBe("readwrite");

    vi.stubGlobal("crossOriginIsolated", true);
    vi.spyOn(WebAssembly.Module, "imports").mockReturnValue(THREADED_IMPORTS);
    const threaded = await createRunner({ syncAccessMode: null });
    await threaded.run(compressCommand());
    expect(harness.buildFdsCalls[1]?.syncAccessMode).toBe("readwrite-unsafe");
  });

  it("registers only Blobs that ask for the proxy", async () => {
    vi.stubGlobal("FileReaderSync", class {});
    const runner = await createRunner();
    await runner.run(compressCommand(), {
      virtualFiles: [
        { path: "/work/plain.iso", source: new Blob(["a"]) },
        { path: "/work/proxy.iso", source: new Blob(["b"]), useProxyHandle: true },
      ],
    });
    expect(harness.proxyRegistered).toEqual(["/work/proxy.iso"]);
  });
});
