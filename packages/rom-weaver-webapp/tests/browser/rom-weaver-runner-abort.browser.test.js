import { afterEach, beforeEach, expect, test, vi } from "vitest";

const workerClientState = vi.hoisted(() => ({
  disposeCalls: 0,
  initCalls: 0,
  initError: null,
  resolveRuns: false,
  runCalls: 0,
  runOptions: [],
  terminateCalls: 0,
}));

const resetWorkerClientState = () => {
  workerClientState.disposeCalls = 0;
  workerClientState.initError = null;
  workerClientState.initCalls = 0;
  workerClientState.resolveRuns = false;
  workerClientState.runCalls = 0;
  workerClientState.runOptions = [];
  workerClientState.terminateCalls = 0;
};

const requireSharedMemory = () => {
  expect(
    typeof SharedArrayBuffer === "function" && globalThis.crossOriginIsolated === true,
    "threaded runner integration tests require SharedArrayBuffer and crossOriginIsolated",
  ).toBe(true);
};

vi.mock("../../src/wasm/workers/browser-worker-client.ts", () => ({
  createBrowserWorkerClient: () => {
    const pendingRuns = new Set();
    return {
      dispose: async () => {
        workerClientState.disposeCalls += 1;
      },
      init: async () => {
        workerClientState.initCalls += 1;
        if (workerClientState.initError) throw workerClientState.initError;
        return {
          mode: "mock",
          threaded: true,
          wasmUrl: "/assets/rom-weaver-app.wasm",
        };
      },
      runJson: (_commandOrRequest, options) => {
        workerClientState.runCalls += 1;
        workerClientState.runOptions.push(options || {});
        if (workerClientState.resolveRuns) {
          return Promise.resolve({
            events: [],
            exitCode: 0,
            nonJsonLines: [],
            ok: true,
            stderr: "",
            traceEvents: [],
            traceNonJsonLines: [],
          });
        }
        return new Promise((_resolve, reject) => {
          pendingRuns.add(reject);
        });
      },
      terminate: () => {
        workerClientState.terminateCalls += 1;
        for (const reject of pendingRuns) {
          reject(Object.assign(new Error("worker terminated"), { code: "TERMINATED" }));
        }
        pendingRuns.clear();
      },
    };
  },
}));

const { resetRomWeaverRunner, runRomWeaverJson } = await import("../../src/workers/rom-weaver/rom-weaver-runner.ts");

beforeEach(async () => {
  await resetRomWeaverRunner();
  resetWorkerClientState();
});

afterEach(async () => {
  await resetRomWeaverRunner();
});

test("aborting a runner run terminates the active worker and recycles the next run", async () => {
  requireSharedMemory();

  const controller = new AbortController();
  const pendingRun = runRomWeaverJson(
    {
      args: {
        source: "/work/input.bin",
      },
      type: "probe",
    },
    { signal: controller.signal },
  );

  await expect.poll(() => workerClientState.runCalls).toBe(1);
  expect(workerClientState.runOptions[0]?.signal).toBeUndefined();

  controller.abort();
  await expect(pendingRun).rejects.toMatchObject({
    code: "CANCELLED",
    name: "AbortError",
  });
  await expect.poll(() => workerClientState.terminateCalls).toBe(1);

  workerClientState.resolveRuns = true;
  const nextRun = await runRomWeaverJson({
    args: {
      source: "/work/input.bin",
    },
    type: "probe",
  });

  expect(nextRun).toMatchObject({
    exitCode: 0,
    ok: true,
  });
  expect(workerClientState.initCalls).toBe(2);
});

test("cancelling while a compress creates its scratch directory never starts the engine", async () => {
  requireSharedMemory();

  const controller = new AbortController();
  let scratchDirectoryName;
  const { value: getFileHandle } = Object.getOwnPropertyDescriptor(
    FileSystemDirectoryHandle.prototype,
    "getFileHandle",
  );
  const spy = vi
    .spyOn(FileSystemDirectoryHandle.prototype, "getFileHandle")
    .mockImplementation(async function (name, options) {
      const handle = await getFileHandle.call(this, name, options);
      if (name === ".keep") {
        scratchDirectoryName = this.name;
        controller.abort();
      }
      return handle;
    });
  try {
    await expect(
      runRomWeaverJson({ args: { input: "/work/input.bin" }, type: "compress" }, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "CANCELLED", name: "AbortError" });
  } finally {
    spy.mockRestore();
  }
  expect(workerClientState.runCalls).toBe(0);
  expect(workerClientState.terminateCalls).toBe(1);
  expect(scratchDirectoryName).toMatch(/^rw-tmp-/);
  const root = await navigator.storage.getDirectory();
  await expect(root.getDirectoryHandle(scratchDirectoryName)).rejects.toMatchObject({ name: "NotFoundError" });
});

test("terminates a newly-created client when runner initialization fails", async () => {
  requireSharedMemory();

  workerClientState.initError = new Error("init boom");
  await expect(
    runRomWeaverJson({
      args: { input: "/work/input.bin" },
      type: "probe",
    }),
  ).rejects.toThrow("init boom");

  expect(workerClientState.initCalls).toBe(1);
  expect(workerClientState.runCalls).toBe(0);
  expect(workerClientState.terminateCalls).toBe(1);
});
