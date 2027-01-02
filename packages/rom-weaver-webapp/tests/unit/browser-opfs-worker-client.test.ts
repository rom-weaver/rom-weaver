import { getEventListeners } from "node:events";
import OPFS_PROXY_WORKER_URL from "../../src/wasm/workers/browser-opfs-proxy-worker.ts?worker&url";
import STAGING_WORKER_URL from "../../src/workers/storage/browser-opfs-staging.worker.ts?worker&url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class FakeWorker {
  static instances: FakeWorker[] = [];
  readonly listeners = new Map<string, Set<(event: unknown) => void>>();
  readonly posted: Array<{ message: unknown; transfer: readonly Transferable[] }> = [];
  terminated = false;

  constructor(
    readonly url: unknown,
    readonly options: unknown,
  ) {
    FakeWorker.instances.push(this);
  }

  addEventListener(type: string, listener: (event: unknown) => void) {
    const listeners = this.listeners.get(type) || new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners.get(type)?.delete(listener);
  }

  postMessage(message: unknown, transfer: readonly Transferable[] = []) {
    this.posted.push({ message, transfer });
  }

  terminate() {
    this.terminated = true;
  }

  emit(type: string, event: unknown) {
    for (const listener of this.listeners.get(type) || []) listener(event);
  }
}

let readBrowserOpfsPrefix: typeof import("../../src/workers/protocol/browser-opfs-worker-client.ts").readBrowserOpfsPrefix;

let requestBrowserOpfsStorage: typeof import("../../src/workers/protocol/browser-opfs-worker-client.ts").requestBrowserOpfsStorage;

beforeEach(async () => {
  vi.resetModules();
  FakeWorker.instances.length = 0;
  vi.stubGlobal("Worker", FakeWorker);
  ({ requestBrowserOpfsStorage, readBrowserOpfsPrefix } =
    await import("../../src/workers/protocol/browser-opfs-worker-client.ts"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("browser OPFS storage worker client", () => {
  it("posts requests, ignores unrelated messages, and resolves matching replies", async () => {
    const pending = requestBrowserOpfsStorage({ action: "list", requestId: "list-1" });
    const worker = FakeWorker.instances[0];
    expect(worker?.posted[0]).toEqual({ message: { action: "list", requestId: "list-1" }, transfer: [] });
    worker?.emit("message", { data: { requestId: "other", success: true } });
    worker?.emit("message", { data: { entries: [], requestId: "list-1", success: true } });
    await expect(pending).resolves.toEqual({ entries: [], requestId: "list-1", success: true });
    expect(worker?.listeners.get("message")?.size).toBe(0);
  });

  it("transfers standalone write buffers and rejects fatal worker errors", async () => {
    const bytes = new Uint8Array([1, 2]);
    const pending = requestBrowserOpfsStorage({ action: "write", bytes, filePath: "/work/file.bin", position: 4 });
    const worker = FakeWorker.instances[0];
    expect(worker?.posted[0]?.message).toMatchObject({ action: "write", filePath: "/work/file.bin", position: 4 });
    expect(worker?.posted[0]?.transfer).toEqual([bytes.buffer]);
    worker?.emit("error", { message: "worker crashed" });
    await expect(pending).rejects.toThrow("worker crashed");
    expect(worker?.terminated).toBe(true);
  });

  it("names each request it was given no id for after its action", () => {
    void requestBrowserOpfsStorage({ action: "list" });
    void requestBrowserOpfsStorage({ action: "remove", filePath: "/work/a" });
    const ids = FakeWorker.instances[0]?.posted.map(({ message }) => (message as { requestId: string }).requestId);
    expect(ids).toEqual([expect.stringMatching(/^opfs-list-\d+$/), expect.stringMatching(/^opfs-remove-\d+$/)]);
  });

  it("rejects when Worker support is unavailable", async () => {
    vi.stubGlobal("Worker", undefined);
    await expect(requestBrowserOpfsStorage({ action: "remove", filePath: "/work/file.bin" })).rejects.toThrow(
      "Browser OPFS storage requires Worker support",
    );
  });

  it("starts one named module worker and reuses it", async () => {
    void requestBrowserOpfsStorage({ action: "list" });
    void requestBrowserOpfsStorage({ action: "list-metadata" });
    expect(FakeWorker.instances).toHaveLength(1);
    expect(FakeWorker.instances[0]?.url).toBe(STAGING_WORKER_URL);
    expect(FakeWorker.instances[0]?.options).toEqual({ name: "rpjs-opfs-storage-worker", type: "module" });
    expect(FakeWorker.instances[0]?.posted).toHaveLength(2);
  });

  it("starts the worker from the configured asset base", async () => {
    // A no-break space, which the URL parser does not strip by itself.
    vi.stubGlobal("__romWeaverWorkerBaseUrl", "\u00a0https://example.test/assets/ ");
    void requestBrowserOpfsStorage({ action: "list" });
    expect(FakeWorker.instances).toHaveLength(1);
    expect(String(FakeWorker.instances[0]?.url)).toBe("https://example.test/assets/browser-opfs-staging.worker.js");
    expect(FakeWorker.instances[0]?.options).toEqual({ name: "rpjs-opfs-storage-worker", type: "module" });
  });

  it.each(["", " ", "invalid base URL", 5])("uses the bundled worker when the asset base is %j", async (baseUrl) => {
    vi.stubGlobal("__romWeaverWorkerBaseUrl", baseUrl);
    void requestBrowserOpfsStorage({ action: "list" });
    expect(FakeWorker.instances.map((worker) => worker.url)).toEqual([STAGING_WORKER_URL]);
  });

  it("ignores a message without data", async () => {
    const pending = requestBrowserOpfsStorage({ action: "list", requestId: "list-1" });
    const worker = FakeWorker.instances[0];
    worker?.emit("message", { data: null });
    worker?.emit("message", { data: { requestId: "list-1", success: true } });
    await expect(pending).resolves.toEqual({ requestId: "list-1", success: true });
    expect(worker?.listeners.get("error")?.size).toBe(0);
  });

  it("stops listening after a fatal error and explains an error without a message", async () => {
    const pending = requestBrowserOpfsStorage({ action: "list" });
    const worker = FakeWorker.instances[0];
    worker?.emit("error", { message: "" });
    await expect(pending).rejects.toThrow("Browser OPFS storage worker failed");
    expect(worker?.listeners.get("message")?.size).toBe(0);
    expect(worker?.listeners.get("error")?.size).toBe(0);
  });

  it("keeps the replacement worker when another request on the dead worker fails late", async () => {
    const first = requestBrowserOpfsStorage({ action: "list" });
    const second = requestBrowserOpfsStorage({ action: "list" });
    const dead = FakeWorker.instances[0];
    const [failFirst, failSecond] = [...(dead?.listeners.get("error") ?? [])];
    failFirst?.({ message: "crashed" });
    await expect(first).rejects.toThrow("crashed");

    void requestBrowserOpfsStorage({ action: "list" });
    failSecond?.({ message: "crashed" });
    await expect(second).rejects.toThrow("crashed");
    void requestBrowserOpfsStorage({ action: "list" });

    expect(FakeWorker.instances).toHaveLength(2);
    expect(FakeWorker.instances[1]?.posted).toHaveLength(2);
    expect(FakeWorker.instances[1]?.terminated).toBe(false);
  });
});

describe("one-shot OPFS prefix worker", () => {
  const getStartedWorker = () => {
    const worker = FakeWorker.instances[0];
    if (!worker) throw new Error("prefix read did not start a worker");
    return worker;
  };
  const getRequest = (worker: FakeWorker) => {
    const request = worker.posted[0]?.message as { requestId: string } | undefined;
    if (!request) throw new Error("prefix read did not post a request");
    return request;
  };
  const assertClosed = (worker: FakeWorker) => {
    expect(worker.terminated).toBe(true);
    for (const listeners of worker.listeners.values()) expect(listeners.size).toBe(0);
  };

  it("resolves only the matching bounded read and terminates its worker", async () => {
    const pending = readBrowserOpfsPrefix("/work/result.bin", 37654);
    const worker = getStartedWorker();
    const request = getRequest(worker);
    expect(request).toMatchObject({ type: "read-prefix", filePath: "/work/result.bin", length: 37654 });
    worker.emit("message", { data: { requestId: "another", type: "read-prefix-complete", bytes: new Uint8Array(1) } });
    expect(worker.terminated).toBe(false);
    const bytes = new Uint8Array([0, 255]);
    worker.emit("message", { data: { requestId: request.requestId, type: "read-prefix-complete", bytes } });
    await expect(pending).resolves.toBe(bytes);
    assertClosed(worker);
  });

  it.each(["error", "messageerror", "read-prefix-error", "oversize", "post-throw", "abort", "timeout"])(
    "cleans up on %s",
    async (kind) => {
      vi.useFakeTimers();
      if (kind === "post-throw")
        vi.spyOn(FakeWorker.prototype, "postMessage").mockImplementation(() => {
          throw new Error("post failed");
        });
      const controller = new AbortController();
      const pending = readBrowserOpfsPrefix("/work/result.bin", 12, controller.signal);
      const rejected = expect(pending).rejects.toBeInstanceOf(Error);
      const worker = getStartedWorker();
      const request = worker.posted[0]?.message as { requestId: string } | undefined;
      if (kind === "error") worker.emit("error", { message: "worker failed" });
      if (kind === "messageerror") worker.emit("messageerror", {});
      if (kind === "read-prefix-error")
        worker.emit("message", { data: { requestId: request?.requestId, type: kind, message: "missing file" } });
      if (kind === "oversize")
        worker.emit("message", {
          data: { requestId: request?.requestId, type: "read-prefix-complete", bytes: new Uint8Array(13) },
        });
      if (kind === "abort") controller.abort(new Error("cancelled"));
      if (kind === "timeout") await vi.advanceTimersByTimeAsync(30_000);
      await rejected;
      assertClosed(worker);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("starts a named module worker and accepts the largest prefix", async () => {
    const pending = readBrowserOpfsPrefix("/work/result.bin", 65536);
    const worker = getStartedWorker();
    expect(worker.options).toEqual({ name: "rpjs-opfs-prefix-worker", type: "module" });
    const { requestId } = getRequest(worker);
    expect(requestId).toMatch(/^opfs-prefix-/);
    const bytes = new Uint8Array(65536);
    worker.emit("message", { data: null });
    worker.emit("message", { data: { bytes, requestId, type: "read-prefix-complete" } });
    await expect(pending).resolves.toBe(bytes);
  });

  it("stops listening to the abort signal once the read settles", async () => {
    const { signal } = new AbortController();
    const pending = readBrowserOpfsPrefix("/work/result.bin", 1, signal);
    expect(getEventListeners(signal, "abort")).toHaveLength(1);
    const worker = getStartedWorker();
    const { requestId } = getRequest(worker);
    worker.emit("message", { data: { bytes: new Uint8Array(1), requestId, type: "read-prefix-complete" } });
    await pending;
    expect(getEventListeners(signal, "abort")).toHaveLength(0);
  });

  it("rejects with the abort reason", async () => {
    const controller = new AbortController();
    const reason = new Error("cancelled");
    const pending = readBrowserOpfsPrefix("/work/result.bin", 1, controller.signal);
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });

  it("rejects with an AbortError when the browser sets no abort reason", async () => {
    const abortError = { message: "OPFS prefix read aborted", name: "AbortError" };
    const signal = Object.assign(new EventTarget(), { aborted: false }) as AbortSignal;
    const pending = readBrowserOpfsPrefix("/work/result.bin", 1, signal);
    signal.dispatchEvent(new Event("abort"));
    await expect(pending).rejects.toMatchObject(abortError);

    const aborted = Object.assign(new EventTarget(), { aborted: true }) as AbortSignal;
    await expect(readBrowserOpfsPrefix("/work/result.bin", 1, aborted)).rejects.toMatchObject(abortError);
  });

  it.each([
    { event: { message: "script blocked" }, message: "script blocked", type: "error" },
    { event: {}, message: "OPFS prefix worker failed", type: "error" },
    { event: {}, message: "OPFS prefix worker returned an unreadable message", type: "messageerror" },
  ])("rejects a worker $type event with '$message'", async ({ event, message, type }) => {
    const pending = readBrowserOpfsPrefix("/work/result.bin", 1);
    getStartedWorker().emit(type, event);
    await expect(pending).rejects.toThrow(message);
  });

  it("names the timeout", async () => {
    vi.useFakeTimers();
    const pending = expect(readBrowserOpfsPrefix("/work/result.bin", 1)).rejects.toThrow("OPFS prefix read timed out");
    await vi.advanceTimersByTimeAsync(30_000);
    await pending;
  });

  const invalidResponse = "OPFS prefix worker returned an invalid response";
  it.each([
    { message: "missing file", name: "an error reply", reply: { message: "missing file", type: "read-prefix-error" } },
    {
      message: invalidResponse,
      name: "a reply of another type",
      reply: { bytes: new Uint8Array(1), type: "read-complete" },
    },
    { message: invalidResponse, name: "a reply without bytes", reply: { type: "read-prefix-complete" } },
    {
      message: invalidResponse,
      name: "more bytes than requested",
      reply: { bytes: new Uint8Array(5), type: "read-prefix-complete" },
    },
  ])("rejects $name", async ({ message, reply }) => {
    const pending = readBrowserOpfsPrefix("/work/result.bin", 4);
    const worker = getStartedWorker();
    worker.emit("message", { data: { ...reply, requestId: getRequest(worker).requestId } });
    await expect(pending).rejects.toThrow(message);
    assertClosed(worker);
  });

  describe("failure diagnostics at debug level", () => {
    type LogRecord = { details?: unknown; level: string; message: string; namespace: string };
    const records: LogRecord[] = [];
    let configureLogger: typeof import("../../src/lib/logging.ts").configureLogger;

    beforeEach(async () => {
      records.length = 0;
      ({ configureLogger } = await import("../../src/lib/logging.ts"));
      configureLogger({ level: "debug", sink: (record) => records.push(record) });
    });

    afterEach(() => configureLogger({ level: "warn", sink: null }));

    /** Fails a prefix read of `filePath` and returns the worker that got the OPFS listing request. */
    const failPrefixRead = async (filePath: string) => {
      const pending = readBrowserOpfsPrefix(filePath, 12);
      const worker = getStartedWorker();
      worker.emit("message", {
        data: { message: "file not found", requestId: getRequest(worker).requestId, type: "read-prefix-error" },
      });
      await expect(pending).rejects.toThrow("file not found");
      const storage = FakeWorker.instances[1];
      if (!storage) throw new Error("the failed read did not request a listing");
      return storage;
    };
    const waitForDiagnostics = () =>
      vi.waitFor(() => {
        const record = records.find(({ message }) => message.startsWith("OPFS prefix read"));
        if (!record) throw new Error("no diagnostics logged yet");
        return record;
      });
    const describeFailure = async (filePath: string, listing: Record<string, unknown>) => {
      const storage = await failPrefixRead(filePath);
      storage.emit("message", { data: { ...listing, requestId: getRequest(storage).requestId } });
      return (await waitForDiagnostics()).message;
    };

    it("does not list OPFS after a read that worked", async () => {
      const pending = readBrowserOpfsPrefix("/work/result.bin", 1);
      const worker = getStartedWorker();
      worker.emit("message", {
        data: { bytes: new Uint8Array(1), requestId: getRequest(worker).requestId, type: "read-prefix-complete" },
      });
      await pending;
      expect(FakeWorker.instances).toHaveLength(1);
    });

    it("lists at most 20 siblings, separated by commas", async () => {
      const names = Array.from({ length: 21 }, (_, index) => `${index}.bin`);
      const message = await describeFailure("/work/dir/lost.bin", {
        entries: names.map((name) => ({ kind: "file", path: `/dir/${name}` })),
        success: true,
      });
      expect(message).toBe(
        `OPFS prefix read failed: parentExists=false parentDir=dir siblings=[${names.slice(0, 20).join(",")}] error=file not found`,
      );
    });

    it("needs a directory at the parent path itself to say that the parent exists", async () => {
      const message = await describeFailure("/work/dir/lost.bin", {
        entries: [
          { kind: "file", path: "/dir" },
          { kind: "directory", path: "/other" },
        ],
        success: true,
      });
      expect(message).toContain("parentExists=false parentDir=dir siblings=[] ");
    });

    it("strips only a leading /work from the parent path", async () => {
      const message = await describeFailure("/data/work/dir/lost.bin", {
        entries: [
          { kind: "directory", path: "/data/work/dir" },
          { kind: "file", path: "/data/work/dir/kept.bin" },
        ],
        success: true,
      });
      expect(message).toContain("parentExists=true parentDir=dir siblings=[kept.bin] ");
    });

    it("lists the OPFS root for a file directly in /work", async () => {
      const message = await describeFailure("/work/lost.bin", {
        entries: [{ kind: "file", path: "/kept.bin" }],
        success: true,
      });
      expect(message).toContain("siblings=[kept.bin] ");
    });

    it("reports an empty listing", async () => {
      expect(await describeFailure("/work/dir/lost.bin", { success: true })).toContain(
        "parentExists=false parentDir=dir siblings=[] ",
      );
    });

    it.each([
      { error: { message: "no access" }, text: "no access" },
      { error: undefined, text: "undefined" },
    ])("reports a listing that failed with '$text'", async ({ error, text }) => {
      expect(await describeFailure("/work/dir/lost.bin", { error, success: false })).toContain(
        `parentExists=null parentDir=dir siblings=[listing failed: ${text}] `,
      );
    });

    it("logs why the listing itself could not run", async () => {
      const storage = await failPrefixRead("/work/dir/lost.bin");
      storage.emit("error", { message: "worker crashed" });
      const record = await waitForDiagnostics();
      expect(record.message).toBe("OPFS prefix read diagnostics failed");
      expect(record.namespace).toBe("browser-opfs-worker-client");
      expect(record.details).toEqual({ error: "worker crashed" });
    });
  });

  it("logs what the parent directory held when a prefix read fails at debug level", async () => {
    const { configureLogger } = await import("../../src/lib/logging.ts");
    const records: Array<{ level: string; message: string }> = [];
    configureLogger({ level: "debug", sink: (record) => records.push(record) });
    try {
      const pending = readBrowserOpfsPrefix("/work/weave-parse/abc/hello.nes", 12);
      const rejected = expect(pending).rejects.toBeInstanceOf(Error);
      const worker = getStartedWorker();
      worker.emit("message", {
        data: {
          requestId: getRequest(worker).requestId,
          type: "read-prefix-error",
          message: "OPFS prefix file not found",
        },
      });
      await rejected;
      await vi.waitFor(() => expect(FakeWorker.instances[1]).toBeDefined());
      const storage = FakeWorker.instances[1] as FakeWorker;
      const request = storage.posted[0]?.message as { action: string; requestId: string };
      expect(request.action).toBe("list-metadata");
      storage.emit("message", {
        data: {
          entries: [
            { kind: "directory", path: "/weave-parse/abc" },
            { kind: "file", path: "/weave-parse/abc/other.ips" },
            { kind: "file", path: "/weave-parse/zzz/unrelated.bin" },
          ],
          requestId: request.requestId,
          success: true,
        },
      });
      await vi.waitFor(() =>
        expect(records.some((record) => record.message.includes("prefix read failed"))).toBe(true),
      );
      const line = records.find((record) => record.message.includes("prefix read failed"));
      expect(line?.level).toBe("debug");
      expect(line?.message).toContain("parentExists=true");
      expect(line?.message).toContain("parentDir=abc");
      expect(line?.message).toContain("siblings=[other.ips]");
    } finally {
      configureLogger({ level: "warn", sink: null });
    }
  });

  it("skips the OPFS listing for a failed prefix read when debug logging is off", async () => {
    const pending = readBrowserOpfsPrefix("/work/weave-parse/abc/hello.nes", 12);
    const rejected = expect(pending).rejects.toBeInstanceOf(Error);
    const worker = getStartedWorker();
    worker.emit("message", {
      data: {
        requestId: getRequest(worker).requestId,
        type: "read-prefix-error",
        message: "OPFS prefix file not found",
      },
    });
    await rejected;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(FakeWorker.instances).toHaveLength(1);
  });

  it("does not spawn for an already aborted read or an invalid bound", async () => {
    const controller = new AbortController();
    controller.abort(new Error("cancelled"));
    await expect(readBrowserOpfsPrefix("/work/result.bin", 12, controller.signal)).rejects.toThrow("cancelled");
    for (const length of [-1, 65537, NaN, 1.5])
      await expect(readBrowserOpfsPrefix("/work/result.bin", length)).rejects.toThrow("prefix length");
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it("rejects worker construction failures before installing a timeout", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "Worker",
      class {
        constructor() {
          throw new Error("worker blocked");
        }
      },
    );
    await expect(readBrowserOpfsPrefix("/work/result.bin", 12)).rejects.toThrow("worker blocked");
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["https://example.test/", "https://example.test/nested/", "invalid base URL"])(
    "uses the bundled proxy worker when asset base is %s",
    async (baseUrl) => {
      vi.stubGlobal("__romWeaverWorkerBaseUrl", baseUrl);
      const pending = readBrowserOpfsPrefix("/work/result.bin", 0);
      const worker = getStartedWorker();
      const request = getRequest(worker);
      worker.emit("message", {
        data: { requestId: request.requestId, type: "read-prefix-complete", bytes: new Uint8Array() },
      });
      await pending;
      assertClosed(worker);
      expect(worker.url).toBe(OPFS_PROXY_WORKER_URL);
    },
  );
});
