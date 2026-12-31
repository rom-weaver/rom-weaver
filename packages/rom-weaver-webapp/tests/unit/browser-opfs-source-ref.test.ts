import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  appleWebKit: false,
  desktopSafari: false,
  environments: [] as unknown[],
  registrations: [] as Array<{ path: string; source: unknown; useProxyHandle?: boolean }>,
  unregisters: [] as Array<ReturnType<typeof vi.fn>>,
}));

vi.mock("../../src/lib/logging.ts", () => ({ emitTraceLog: vi.fn() }));
vi.mock("../../src/platform/shared/webkit-runtime.ts", () => ({
  isAppleMobileWebKit: (environment: unknown) => {
    state.environments.push(environment);
    return state.appleWebKit;
  },
  isWebKitDesktopSafari: () => state.desktopSafari,
}));
vi.mock("../../src/storage/browser/browser-source-primitives.ts", () => ({
  getBrowserSourceBlob: (source: unknown) => {
    if (source && typeof source === "object" && "blob" in source) return (source as { blob: Blob }).blob;
    return typeof Blob !== "undefined" && source instanceof Blob ? source : null;
  },
  getBrowserSourceHandle: (source: unknown) =>
    source && typeof source === "object" && "handle" in source ? (source as { handle: unknown }).handle : null,
}));
vi.mock("../../src/workers/protocol/browser-virtual-files.ts", () => ({
  registerBrowserVirtualFile: vi.fn((entry: { path: string; source: unknown; useProxyHandle?: boolean }) => {
    state.registrations.push(entry);
    const unregister = vi.fn(() => undefined);
    state.unregisters.push(unregister);
    return unregister;
  }),
}));
vi.mock("../../src/workers/protocol/opfs-path.ts", () => ({
  getManagedOpfsFileHandle: vi.fn(async () => ({ getFile: async () => ({ size: 321 }) })),
}));

const { emitTraceLog } = await import("../../src/lib/logging.ts");
const { getManagedOpfsFileHandle } = await import("../../src/workers/protocol/opfs-path.ts");
const { createBrowserOpfsSourceRef, getStagedInputMs } =
  await import("../../src/workers/protocol/browser-opfs-source-ref.ts");

const options = (overrides: Record<string, unknown> = {}) => ({
  mountPoint: "/work/",
  pathPrefix: "session/input",
  ...overrides,
});

beforeEach(() => {
  state.appleWebKit = false;
  state.desktopSafari = false;
  state.environments.length = 0;
  state.registrations.length = 0;
  state.unregisters.length = 0;
  vi.stubGlobal("navigator", { maxTouchPoints: 0, platform: "Linux", userAgent: "Chrome" });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("browser OPFS source references", () => {
  it("uses an existing OPFS path, records staging time, and consumes it once", async () => {
    const ref = await createBrowserOpfsSourceRef(
      { fileName: "game.bin", filePath: "/work/game.bin" },
      "fallback.bin",
      options(),
    );
    expect(ref).toMatchObject({ fileName: "game.bin", filePath: "/work/game.bin", size: 321, storageKind: "opfs" });
    expect(getStagedInputMs(["/work/game.bin", "/work/missing"])).toBe(0);
    expect(getStagedInputMs(["/work/game.bin"])).toBeUndefined();
    await ref.cleanup();
    expect(state.registrations).toEqual([]);
  });

  it("registers a normalized virtual File keeping colons and releases its visible path on cleanup", async () => {
    const file = new File(["bytes"], "../bad:name?.bin", { type: "application/octet-stream", lastModified: 17 });
    const ref = await createBrowserOpfsSourceRef(file, "fallback.bin", options({ pathPrefixInPath: true }));
    expect(ref).toMatchObject({ fileName: "bad:name_.bin", virtual: true, size: 5 });
    expect(ref.filePath).toMatch(/\/work\/session_input\/bad:name_.bin$/u);
    expect(state.registrations[0]).toMatchObject({ path: ref.filePath, useProxyHandle: false });
    await ref.cleanup();
    expect(state.unregisters[0]).toHaveBeenCalledTimes(1);

    const reused = await createBrowserOpfsSourceRef(file, "fallback.bin", options({ pathPrefixInPath: true }));
    expect(reused.filePath).toBe(ref.filePath);
    await reused.cleanup();
  });

  it("preserves Unicode basenames while sanitizing unsafe path characters", async () => {
    for (const name of ["café.bin.gz", "cafe\u0301.bin.gz", "ゲーム.bin.gz"]) {
      const ref = await createBrowserOpfsSourceRef(new File(["payload"], name), "fallback.bin", options());
      expect(ref.fileName).toBe(name);
      expect(ref.filePath).toBe(`/work/${name}`);
      await ref.cleanup();
    }
    const unsafe = await createBrowserOpfsSourceRef(
      new File(["payload"], "../café\u0000\u0085:name?.gz"),
      "fallback.bin",
      options(),
    );
    expect(unsafe.fileName).toBe("café_:name_.gz");
    expect(unsafe.filePath).toBe("/work/café_:name_.gz");
    await unsafe.cleanup();
  });

  it("supports Blob and FileSystemFileHandle sources and preserves inferred names", async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "application/octet-stream" });
    const blobRef = await createBrowserOpfsSourceRef({ blob, name: "blob.dat" }, "fallback.bin", options());
    expect(blobRef).toMatchObject({ fileName: "blob.dat", size: 3, virtual: true });
    await blobRef.cleanup();

    const handleFile = new File(["handle"], "handle.rom");
    const handleRef = await createBrowserOpfsSourceRef(
      { handle: { getFile: async () => handleFile }, fileName: "ignored.rom" },
      "fallback.bin",
      options(),
    );
    expect(handleRef).toMatchObject({ fileName: "ignored.rom", size: 6, virtual: true });
    await handleRef.cleanup();
  });

  it("uses the proxy handle for large WebKit inputs but not small inputs", async () => {
    state.appleWebKit = true;
    vi.stubGlobal("navigator", { maxTouchPoints: 5, platform: "iPhone", userAgent: "Mozilla/5.0 Safari" });
    const large = new File([new Uint8Array(64 * 1024 * 1024)], "large.iso");
    const largeRef = await createBrowserOpfsSourceRef(large, "fallback.bin", options());
    expect(state.registrations.at(-1)).toMatchObject({ useProxyHandle: true });
    await largeRef.cleanup();

    const small = new File([new Uint8Array([1])], "small.bin");
    const smallRef = await createBrowserOpfsSourceRef(small, "fallback.bin", options());
    expect(state.registrations.at(-1)).toMatchObject({ useProxyHandle: false });
    await smallRef.cleanup();
  });

  it("supports desktop Safari detection, unique collision names, and unsupported input errors", async () => {
    state.desktopSafari = true;
    const first = await createBrowserOpfsSourceRef(new File(["one"], "same.bin"), "fallback.bin", options());
    const second = await createBrowserOpfsSourceRef(new File(["two"], "same.bin"), "fallback.bin", options());
    expect(second.filePath).not.toBe(first.filePath);
    expect(second.filePath).toMatch(/same-2\.bin$/u);
    await first.cleanup();
    await second.cleanup();

    await expect(createBrowserOpfsSourceRef({ nope: true }, "fallback.bin", options())).rejects.toThrow(
      "Browser worker inputs must be File, Blob, FileSystemFileHandle, or OPFS path values",
    );
  });

  it("reclaims an allocated name if virtual-file registration fails", async () => {
    const virtualFiles = await import("../../src/workers/protocol/browser-virtual-files.ts");
    vi.mocked(virtualFiles.registerBrowserVirtualFile).mockImplementationOnce(() => {
      throw new Error("registry full");
    });
    const file = new File(["data"], "recover.bin");
    await expect(createBrowserOpfsSourceRef(file, "fallback.bin", options())).rejects.toThrow("registry full");
    await expect(createBrowserOpfsSourceRef(file, "fallback.bin", options())).resolves.toMatchObject({
      filePath: expect.stringMatching(/recover\.bin$/u),
    });
  });
});

/** The File handed to the virtual file registry for the newest source. */
const registeredFile = () => state.registrations.at(-1)?.source as File;

const UNSUPPORTED = "Browser worker inputs must be File, Blob, FileSystemFileHandle, or OPFS path values";

describe("sources that already have an OPFS path", () => {
  it.each([
    ["a path string", "/work/game.bin"],
    ["a wrapped path string", { source: "/work/game.bin" }],
    ["a wrapped record with a path", { source: { filePath: "/work/game.bin" } }],
    ["a record with a path beside its data", { data: { note: "no path here" }, filePath: "/work/game.bin" }],
  ])("reads %s in place", async (_name, source) => {
    const ref = await createBrowserOpfsSourceRef(source, "fallback.bin", options());
    expect(ref).toMatchObject({ filePath: "/work/game.bin", kind: "path", size: 321, storageKind: "opfs" });
    expect(getManagedOpfsFileHandle).toHaveBeenLastCalledWith(
      "/work/game.bin",
      expect.objectContaining({ navigatorObject: navigator }),
    );
    expect(state.registrations).toEqual([]);
  });

  it("names a source that has only a path with the fallback", async () => {
    const ref = await createBrowserOpfsSourceRef({ filePath: "/work/x" }, "fallback.bin", options());
    expect(ref.fileName).toBe("fallback.bin");
  });

  it.each([
    ["is missing", null],
    ["cannot be read", { getFile: () => Promise.reject(new Error("gone")) } as unknown as FileSystemFileHandle],
  ])("leaves the size out when the file %s", async (_name, handle) => {
    vi.mocked(getManagedOpfsFileHandle).mockResolvedValueOnce(handle);
    const ref = await createBrowserOpfsSourceRef("/work/game.bin", "fallback.bin", options());
    expect(ref).toMatchObject({ filePath: "/work/game.bin", size: undefined });
  });

  it("leaves the size out when the file cannot be opened", async () => {
    vi.mocked(getManagedOpfsFileHandle).mockRejectedValueOnce(new Error("gone"));
    const ref = await createBrowserOpfsSourceRef("/work/game.bin", "fallback.bin", options());
    expect(ref.size).toBeUndefined();
  });

  it.each([
    ["nothing", null],
    ["a blank string", "  "],
    ["a record with a blank path", { filePath: "  " }],
    ["a record with a path that is not text", { filePath: 5 }],
    ["a function with a path", Object.assign(() => undefined, { filePath: "/work/game.bin" })],
  ])("refuses %s", async (_name, source) => {
    await expect(createBrowserOpfsSourceRef(source, "fallback.bin", options())).rejects.toThrow(UNSUPPORTED);
  });
});

describe("the File registered for a virtual input", () => {
  it("is the caller's own File, not a copy", async () => {
    const file = new File(["data"], "game.bin");
    const ref = await createBrowserOpfsSourceRef(file, "fallback.bin", options());
    expect(registeredFile()).toBe(file);
    expect(ref).toMatchObject({ kind: "path", storageKind: "opfs" });
    await ref.cleanup();
  });

  it("keeps a Blob's bytes, name, type, and date", async () => {
    const blob = Object.assign(new Blob(["data"], { type: "application/x-rom" }), { lastModified: 17 });
    const ref = await createBrowserOpfsSourceRef({ blob, name: "game.bin" }, "fallback.bin", options());
    const file = registeredFile();
    expect(file).toBeInstanceOf(File);
    expect(file).toMatchObject({ lastModified: 17, name: "game.bin", type: "application/x-rom" });
    expect(await file.text()).toBe("data");
    await ref.cleanup();
  });

  it("ignores a Blob date that is not a number", async () => {
    const blob = Object.assign(new Blob(["data"]), { lastModified: "17" });
    const before = Date.now();
    const ref = await createBrowserOpfsSourceRef({ blob, name: "game.bin" }, "fallback.bin", options());
    expect(registeredFile().lastModified).toBeGreaterThanOrEqual(before);
    await ref.cleanup();
  });

  it("gives a bare Blob the fallback name and a binary type", async () => {
    const ref = await createBrowserOpfsSourceRef({ blob: new Blob(["data"]), name: " " }, "fallback.bin", options());
    expect(registeredFile()).toMatchObject({ name: "fallback.bin", type: "application/octet-stream" });
    await ref.cleanup();
  });

  it("names an input that has no name at all", async () => {
    const ref = await createBrowserOpfsSourceRef(new Blob(["data"]), "", options());
    expect(registeredFile().name).toBe("input.bin");
    expect(ref).toMatchObject({ fileName: "input.bin", filePath: "/work/input.bin" });
    await ref.cleanup();
  });

  it("uses the fallback when a name has no usable characters", async () => {
    const ref = await createBrowserOpfsSourceRef(new File(["data"], "???"), "fallback.bin", options());
    expect(ref).toMatchObject({ fileName: "fallback.bin", filePath: "/work/fallback.bin" });
    await ref.cleanup();
  });

  it.each([
    ["game.bin", "game.bin"],
    [" ", "fallback.bin"],
  ])("converts a Blob from a file handle named %j", async (name, expected) => {
    const handle = { getFile: async () => new Blob(["data"]) };
    const ref = await createBrowserOpfsSourceRef({ handle, name }, "fallback.bin", options());
    expect(registeredFile()).toBeInstanceOf(File);
    expect(registeredFile().name).toBe(expected);
    await ref.cleanup();
  });

  it("finds a Blob or file handle inside a wrapper", async () => {
    const file = new File(["data"], "game.bin");
    const handleRef = await createBrowserOpfsSourceRef(
      { source: { handle: { getFile: async () => file } } },
      "fallback.bin",
      options(),
    );
    expect(registeredFile()).toBe(file);
    await handleRef.cleanup();

    const blobRef = await createBrowserOpfsSourceRef({ source: { blob: file } }, "fallback.bin", options());
    expect(registeredFile()).toBe(file);
    await blobRef.cleanup();
  });

  it("says that a Blob needs File support when the runtime has none", async () => {
    const blob = new Blob(["data"]);
    vi.stubGlobal("File", undefined);
    await expect(createBrowserOpfsSourceRef({ blob, name: "game.bin" }, "fallback.bin", options())).rejects.toThrow(
      "Browser worker Blob inputs require File support",
    );
  });
});

describe("virtual input paths", () => {
  it.each([
    ["the given mount point", "/mnt/disk//", "/mnt/disk/game.bin"],
    ["the default mount point", "", "/work/game.bin"],
  ])("are under %s", async (_name, mountPoint, expected) => {
    const ref = await createBrowserOpfsSourceRef(new File(["data"], "game.bin"), "", options({ mountPoint }));
    expect(ref.filePath).toBe(expected);
    await ref.cleanup();
  });

  it("take the smallest free number for a repeated name, whatever other names are live", async () => {
    const create = (name: string) => createBrowserOpfsSourceRef(new File(["data"], name), "", options());
    const other = await create("other.bin");
    const first = await create("game.bin");
    const second = await create("game.bin");
    const third = await create("game.bin");
    expect([other, first, second, third].map((ref) => ref.filePath)).toEqual([
      "/work/other.bin",
      "/work/game.bin",
      "/work/game-2.bin",
      "/work/game-3.bin",
    ]);
    await second.cleanup();
    const reused = await create("game.bin");
    expect(reused.filePath).toBe("/work/game-2.bin");
    await Promise.all([other, first, third, reused].map((ref) => ref.cleanup()));
  });

  it("have no extra folder when the prefix has no usable characters", async () => {
    const ref = await createBrowserOpfsSourceRef(
      new File(["data"], "game.bin"),
      "",
      options({ pathPrefix: "...", pathPrefixInPath: true }),
    );
    expect(ref.filePath).toBe("/work/game.bin");
    await ref.cleanup();
  });
});

describe("the WebKit proxy read path", () => {
  const PROXY_MIN_BYTES = 64 * 1024 * 1024;

  /** Register a File that reports `size` bytes, and return whether it reads through the proxy. */
  const usesProxy = async (size: number) => {
    const file = Object.defineProperty(new File([], "game.iso"), "size", { value: size });
    const ref = await createBrowserOpfsSourceRef(file, "", options());
    await ref.cleanup();
    return state.registrations.at(-1)?.useProxyHandle;
  };

  it("starts at 64 MiB", async () => {
    state.appleWebKit = true;
    expect(await usesProxy(PROXY_MIN_BYTES - 1)).toBe(false);
    expect(await usesProxy(PROXY_MIN_BYTES)).toBe(true);
  });

  it("is for WebKit only, judged by the browser's own details", async () => {
    expect(await usesProxy(PROXY_MIN_BYTES)).toBe(false);
    expect(state.environments).toEqual([{ maxTouchPoints: 0, platform: "Linux", userAgent: "Chrome" }]);
    state.desktopSafari = true;
    expect(await usesProxy(PROXY_MIN_BYTES)).toBe(true);
  });

  it("is off without a user agent, even when the platform looks like WebKit", async () => {
    state.appleWebKit = true;
    vi.stubGlobal("navigator", { maxTouchPoints: 5, platform: "iPhone", userAgent: "" });
    expect(await usesProxy(PROXY_MIN_BYTES)).toBe(false);
  });

  it("is off where there is no navigator", async () => {
    state.appleWebKit = true;
    vi.stubGlobal("navigator", undefined);
    expect(await usesProxy(PROXY_MIN_BYTES)).toBe(false);
    Reflect.deleteProperty(globalThis, "navigator");
    expect(await usesProxy(PROXY_MIN_BYTES)).toBe(false);
  });
});

it("sends its trace records to the caller's log at the caller's level", async () => {
  const onLog = vi.fn();
  vi.mocked(emitTraceLog).mockClear();
  const ref = await createBrowserOpfsSourceRef(
    new File(["data"], "game.bin"),
    "",
    options({ trace: { logLevel: "trace", onLog } }),
  );
  await ref.cleanup();
  expect(emitTraceLog).toHaveBeenCalled();
  for (const [context] of vi.mocked(emitTraceLog).mock.calls)
    expect(context).toMatchObject({ logLevel: "trace", onLog });
});

describe("trace records", () => {
  /** The message and details of every trace record sent while creating a source reference. */
  const traceOf = async (source: unknown, fallbackFileName = "fallback.bin") => {
    vi.mocked(emitTraceLog).mockClear();
    const ref = await createBrowserOpfsSourceRef(source, fallbackFileName, options()).catch(() => null);
    await ref?.cleanup();
    const { calls } = vi.mocked(emitTraceLog).mock;
    expect(calls.map(([context]) => context.namespace)).toEqual(calls.map(() => "runtime:browser-opfs-source-ref"));
    return calls.map(([, message, details]) => [message, details]);
  };

  it("describe a path that is read in place", async () => {
    expect(await traceOf({ data: "/work/game.bin", size: 12 })).toEqual([
      [
        "create source ref started",
        {
          directSourceKind: "path-string",
          fallbackFileName: "fallback.bin",
          fileName: "game.bin",
          pathPrefix: "session/input",
          sizeHint: 12,
          sourceKind: "object",
        },
      ],
      [
        "[perf] using existing OPFS path source (no staging needed)",
        { fileName: "game.bin", filePath: "/work/game.bin", sizeHint: 12, stagingMs: 0 },
      ],
    ]);
  });

  it("describe a Blob and its registration", async () => {
    const records = await traceOf({ blob: new Blob(["data"]), name: "game.bin" });
    expect(records.slice(1)).toEqual([
      ["using Blob source", { fileName: "game.bin", size: 4, sourceKind: "blob" }],
      [
        "registering virtual input",
        {
          fileName: "game.bin",
          size: 4,
          sourceKind: "file",
          useProxyHandle: false,
          virtualPath: "/work/game.bin",
        },
      ],
      ["registered virtual input", { fileName: "game.bin", size: 4, virtualPath: "/work/game.bin" }],
    ]);
  });

  it.each([
    ["its own name", new File(["data"], "disk.bin"), "game.bin", "disk.bin"],
    ["the source's name when the file has none", new Blob(["data"]), "game.bin", "game.bin"],
    ["the fallback when nothing has a name", new Blob(["data"]), " ", "fallback.bin"],
  ])("give a file handle %s", async (_name, file, name, fileName) => {
    const records = await traceOf({ handle: { getFile: async () => file }, name });
    expect(records[1]).toEqual(["using FileSystemFileHandle source", { fileName, size: 4 }]);
  });

  it("describe a source that is refused", async () => {
    const records = await traceOf({ data: { note: "no bytes" }, name: "game.bin" });
    expect(records.slice(1)).toEqual([
      [
        "source ref unsupported",
        {
          directSourceKind: "object",
          fallbackFileName: "fallback.bin",
          fileName: "game.bin",
          sourceKind: "object",
        },
      ],
    ]);
  });
});
