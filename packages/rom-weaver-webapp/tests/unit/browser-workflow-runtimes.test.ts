import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  archiveCreate: vi.fn(),
  extract: vi.fn(),
  extractAll: vi.fn(),
  ingest: vi.fn(),
  probe: vi.fn(),
  compressionCreate: vi.fn(),
  staged: [] as Array<{
    cleanup: ReturnType<typeof vi.fn>;
    fileName: string;
    filePath: string;
    size?: number;
    virtual?: boolean;
  }>,
  virtualSources: new Map<string, unknown>(),
  updatedVirtual: [] as Array<{ path: string; source: unknown }>,
  removed: [] as string[],
  fallbackAvailable: true,
}));

vi.mock("../../src/lib/compression/container-format-registry.ts", () => ({
  isRomSpecificCompressionFormat: (format: string) => ["chd", "rvz", "z3ds"].includes(format),
  getRomSpecificExtractedFileName: (format: string, input: { fileName?: string }) =>
    `${String(input.fileName || "input").replace(/\.[^.]+$/u, "")}.${format === "chd" ? "bin" : "iso"}`,
  ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY: {
    chd: {
      pathPrefix: { create: "chd-create", extract: "chd-extract", sidecar: "chd-sidecar" },
      scope: "chd",
      fallbackFileName: "input.chd",
    },
    rvz: { pathPrefix: { create: "rvz-create", extract: "rvz-extract" }, scope: "rvz", fallbackFileName: "input.rvz" },
    z3ds: {
      pathPrefix: { create: "z3ds-create", extract: "z3ds-extract" },
      scope: "z3ds",
      fallbackFileName: "input.z3ds",
    },
  },
}));
vi.mock("../../src/lib/input/rom-specific-file-utils.ts", () => ({
  replaceCuePatchFileName: (contents: string, target: string) => contents.replace("track.bin", target),
}));
vi.mock("../../src/lib/path-utils.ts", () => ({
  getPathBaseName: (path: string, fallback = "") =>
    String(path || fallback)
      .split(/[\\/]/u)
      .pop() || fallback,
}));
vi.mock("../../src/lib/runtime/run-output-paths.ts", () => ({
  createRomWeaverOutputScope: vi.fn(() => ({
    cleanup: vi.fn(async () => undefined),
    createOutputCleanups: vi.fn(async (paths) => paths.map(() => vi.fn(async () => undefined))),
    rootPath: "/work/output-scope",
    selectOutputPath: vi.fn((_dir: string, name: string) => `/work/output-scope/${name}`),
  })),
}));
vi.mock("../../src/lib/runtime/run-result-parsing.ts", () => ({
  romTypeFromEmittedFile: (entry: unknown) => (entry as { platform?: string })?.platform,
}));
vi.mock("../../src/lib/runtime/wasm-command-runtime.ts", () => ({
  invokeRomWeaverCompressionCreateWorker: state.compressionCreate,
  invokeRomWeaverExtractAllWorker: state.extractAll,
  invokeRomWeaverExtractWorker: state.extract,
  invokeRomWeaverIngestWorker: state.ingest,
  runRomWeaverProbeWorker: state.probe,
  normalizeCodecEntries: (value: unknown) => (Array.isArray(value) ? value : value ? [value] : []),
}));
vi.mock("../../src/lib/runtime/workflow-runtime-worker-helpers.ts", () => ({
  attachRomSpecificOutputMetadata: (output: Record<string, unknown>, metadata: Record<string, unknown>) =>
    Object.assign(output, metadata),
  createCompressionExtractResult: (outputs: unknown[]) => ({ outputs }),
  normalizeCompressionWorkerEntries: (entries: unknown[]) => entries,
}));
vi.mock("../../src/storage/browser/browser-output-storage-guard.ts", () => ({
  ensureBrowserStorageAvailableForOutput: vi.fn(async () => undefined),
  withBrowserOutputStorageFailureContext: async (error: unknown) => error,
}));
vi.mock("../../src/workers/protocol/browser-virtual-files.ts", () => ({
  getBrowserVirtualFileSource: (path: string) => state.virtualSources.get(path),
  updateBrowserVirtualFileSource: (path: string, source: unknown) => {
    state.updatedVirtual.push({ path, source });
    state.virtualSources.set(path, source);
  },
}));
vi.mock("../../src/platform/browser/workflow-runtime-helpers.ts", () => ({
  EXTRACT_CHECKSUM_ALGORITHMS: ["crc32", "md5"],
  emitBrowserWorkflowTrace: vi.fn(),
  findExtractedFile: (entries: Array<{ fileName?: string; path?: string }>, wanted: string) =>
    entries.find(
      (entry) => (entry.fileName || entry.path || "") === wanted || (entry.path || "").endsWith(`/${wanted}`),
    ) ?? null,
  getFileStem: (value: string) => value.replace(/\.[^.]+$/u, ""),
  getPathDerivedFileName: (_path: string, name: string) => `staged-${name}`,
  getPathDirectory: (path: string) => String(path).split("/").slice(0, -1).join("/") || "/",
  getPathBaseName: (path: string, fallback = "") =>
    String(path || fallback)
      .split("/")
      .pop() || fallback,
  isCueEntryName: (name: string) => /\.cue$/iu.test(name),
  joinPath: (...parts: string[]) => parts.join("/").replace(/\/+/gu, "/"),
  normalizeEntryPath: (path: string) => path.replace(/\\/gu, "/"),
  normalizeRomSpecificEntryNameForSource: (entry: string, _staged: string, source: string) =>
    entry.replace(/^staged-/u, "").replace(/^[^.]+/u, source.replace(/\.[^.]+$/u, "")),
  replaceProgressSourceLabel: (progress: unknown) => progress,
  toLevelProfile: (level: unknown) => level,
  uniqueNonEmptyStrings: (values: string[]) => [...new Set(values.filter(Boolean))],
  withCodecLevel: (codec: unknown, level: unknown) =>
    level === undefined ? codec : `${String(codec || "")}:${String(level)}`,
}));
vi.mock("../../src/platform/browser/workflow-runtime-vfs-cleanup.ts", () => ({
  browserVfs: {
    remove: vi.fn(async (path: string) => {
      state.removed.push(path);
    }),
    stat: vi.fn(async () => (state.fallbackAvailable ? { size: 33 } : null)),
  },
  filterOutputCandidatesAwayFromSource: (paths: string[], source: string) => paths.filter((path) => path !== source),
  getBrowserExtractOutputPathCandidates: (_root: string, name: string) => [
    `/work/output-scope/${name}`,
    `/work/fallback/${name}`,
  ],
  readTextFromBrowserVfs: vi.fn(async () => 'FILE "track.bin" BINARY'),
  selectPreferredExtractedFile: vi.fn(async ({ emittedFiles }: { emittedFiles: unknown[] }) => emittedFiles[0]),
  sumBrowserVfsPathBytes: vi.fn(async (paths: string[]) => paths.length * 10),
  waitForBrowserVfsPath: vi.fn(async () => true),
  writeTextToBrowserVfs: vi.fn(async () => undefined),
}));

const { createBrowserArchiveRuntime } = await import("../../src/platform/browser/workflow-runtime-archive.ts");
const { createBrowserChdRuntime, stripPrimaryChdTrackSuffix } =
  await import("../../src/platform/browser/workflow-runtime-chd.ts");
const { createBrowserDiscFormatsRuntime } = await import("../../src/platform/browser/workflow-runtime-disc-formats.ts");

function makeIo() {
  const stageSource = vi.fn(async (request: { source: unknown; fallbackFileName: string }) => {
    const staged = state.staged.shift() || {
      cleanup: vi.fn(async () => undefined),
      fileName: request.fallbackFileName,
      filePath: `/work/${request.fallbackFileName}`,
      size: 10,
    };
    return staged;
  });
  return {
    createWorkerOutput: vi.fn(async (result: Record<string, unknown>, fallback: string) => ({
      dispose: vi.fn(async () => {
        if (typeof result.cleanup === "function") await result.cleanup();
      }),
      fileName: result.fileName || fallback,
      path: result.filePath || "/work/output.bin",
      size: result.size || 0,
    })),
    runPathWorkerToOutput: vi.fn(async (request: { run: (source: unknown) => Promise<unknown> }) => {
      const staged = { filePath: "/work/input.bin", fileName: "input.bin" };
      const result = await request.run(staged);
      return { fileName: (result as { fileName?: string })?.fileName || "output.bin", path: "/work/output.bin" };
    }),
    stageSource,
    stageSources: vi.fn(async (requests: Parameters<typeof stageSource>[0][]) => {
      const results = await Promise.allSettled(requests.map((request) => stageSource(request)));
      const staged = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
      const failure = results.find((result) => result.status === "rejected");
      if (failure?.status === "rejected") {
        await Promise.all(staged.map((entry) => entry.cleanup()));
        throw failure.reason;
      }
      return staged;
    }),
  };
}

let io: ReturnType<typeof makeIo>;

beforeEach(() => {
  vi.clearAllMocks();
  state.staged.length = 0;
  state.virtualSources.clear();
  state.updatedVirtual.length = 0;
  state.removed.length = 0;
  state.fallbackAvailable = true;
  io = makeIo();
  state.compressionCreate.mockResolvedValue({ fileName: "output.bin", filePath: "/work/output.bin", size: 30 });
  state.extract.mockResolvedValue({ fileName: "game.bin", filePath: "/work/game.bin", sizeBytes: 20 });
  state.probe.mockResolvedValue({ entries: [{ filename: "game.bin" }] });
});

describe("browser archive runtime", () => {
  it.each(["Disc.cue", "Disc.gdi", "日本 : Disc.cue", "日本 : Disc.gdi"])(
    "preserves grouped disc filenames and references for %s",
    async (name) => {
      const runtime = createBrowserArchiveRuntime(io as never);
      const source = new File(['FILE "Track 日本 : 01.bin" BINARY'], name);
      const track = new File(["track"], "Track 日本 : 01.bin");
      state.extractAll.mockResolvedValueOnce([]);
      await runtime.extract?.({ source, companionFiles: [track], entries: [], extractAll: true });
      const files = io.stageSource.mock.calls.map(([request]) => request.source as File);
      expect(files.map((file) => file.name)).toEqual([name, track.name]);
      expect(await files[0]?.text()).toBe(await source.text());
    },
  );

  it.each(["cue", "gdi"])("rewrites sanitized and directory references for grouped %s files", async (extension) => {
    const source = new File(
      [
        extension === "cue"
          ? 'FILE "folder/Track*.bin" BINARY\n TRACK 01 MODE1/2352\n INDEX 01 00:00:00'
          : '1\n1 45000 4 2352 "folder/Track*.bin" 0\n',
      ],
      `Disc*.${extension}`,
    );
    const runtime = createBrowserArchiveRuntime(io as never);
    state.extractAll.mockResolvedValueOnce([]);
    await runtime.extract?.({
      source,
      companionFiles: [new File(["track"], "Track*.bin")],
      entries: [],
      extractAll: true,
    });
    const files = io.stageSource.mock.calls.map(([request]) => request.source as File);
    expect(files.map((file) => file.name)).toEqual([`Disc_.${extension}`, "Track_.bin"]);
    expect(await files[0]?.text()).toContain('"Track_.bin"');
    expect(await files[0]?.text()).not.toContain("folder/");
  });

  it("cleans the extracted names only when asked", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    const source = new File(["archive"], "game.zip");
    state.extractAll.mockResolvedValue([]);
    await runtime.extract?.({ source, entries: [], extractAll: true });
    await runtime.extract?.({ source, entries: [], extractAll: true, options: { cleanNames: true } });
    expect(state.extractAll.mock.calls.map(([request]) => request.cleanNames)).toEqual([undefined, true]);
  });

  it("rejects companion filenames that collide after disc staging normalization", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    await expect(
      runtime.extract?.({
        source: new File(["cue"], "Disc.cue"),
        companionFiles: [new File(["one"], "Track*.bin"), new File(["two"], "Track_.bin")],
        entries: [],
        extractAll: true,
      }),
    ).rejects.toThrow("Duplicate companion filename.");
  });

  it("stages NFS companions in one isolated directory with canonical basenames", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    const source = new File(["header"], "HIF_000000.NFS");
    const companions = [new File(["segment"], "HIF_000001.NFS"), new File(["key"], "HTK.BIN")];
    const files = [source, ...companions];
    const stagedFiles = files.map((file) => ({
      cleanup: vi.fn(async () => undefined),
      fileName: file.name.toLowerCase(),
      filePath: `/work/group/${file.name.toLowerCase()}`,
    }));
    const cleanups = stagedFiles.map((file) => file.cleanup);
    state.staged.push(...stagedFiles);
    state.extractAll.mockResolvedValueOnce([]);
    await runtime.extract?.({ source, companionFiles: companions, entries: [], extractAll: true });
    expect(io.stageSource).toHaveBeenCalledTimes(3);
    const requests = io.stageSource.mock.calls.map(([request]) => request);
    expect(requests).toEqual(
      files.map((file) =>
        expect.objectContaining({
          fallbackFileName: file.name.toLowerCase(),
          pathPrefix: expect.stringMatching(/^archive-input-/),
          pathPrefixInPath: true,
          source: expect.any(File),
        }),
      ),
    );
    for (const [index, request] of requests.entries()) {
      const original = files[index];
      if (!original) throw new Error("Unexpected staged companion");
      expect(request.source).not.toBe(original);
      expect((request.source as File).name).toBe(original.name.toLowerCase());
      expect(await (request.source as File).text()).toBe(await original.text());
    }
    expect(new Set(requests.map((request) => (request as { pathPrefix?: string }).pathPrefix)).size).toBe(1);
    expect(state.extractAll).toHaveBeenCalledWith(
      expect.objectContaining({
        knownInputPaths: files.map((file) => `/work/group/${file.name.toLowerCase()}`),
      }),
      expect.any(Function),
      undefined,
    );
    for (const cleanup of cleanups) expect(cleanup).toHaveBeenCalledOnce();
  });

  it("stages split WBFS parts under the source's own stem so the output keeps its case", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    const source = new File(["header"], "Brawl (USA).WBFS");
    const companions = [new File(["part"], "brawl (usa).wbf1"), new File(["part"], "Brawl (USA).WBF2")];
    state.extractAll.mockResolvedValueOnce([]);
    await runtime.extract?.({ source, companionFiles: companions, entries: [], extractAll: true });
    const names = io.stageSource.mock.calls.map(([request]) => (request.source as File).name);
    expect(names).toEqual(["Brawl (USA).wbfs", "Brawl (USA).wbf1", "Brawl (USA).wbf2"]);
  });

  it("probes grouped NFS inputs with every companion visible and cleans up after failure", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    const files = [new File(["header"], "HIF_000000.NFS"), new File(["key"], "HTK.BIN")] as const;
    const stagedFiles = files.map((file) => ({
      cleanup: vi.fn(async () => undefined),
      fileName: file.name.toLowerCase(),
      filePath: `/work/probe/${file.name.toLowerCase()}`,
    }));
    const cleanups = stagedFiles.map((file) => file.cleanup);
    state.staged.push(...stagedFiles);
    state.probe.mockRejectedValueOnce(new Error("invalid key"));
    await expect(runtime.probe?.({ source: files[0], companionFiles: [files[1]], format: "nfs" })).rejects.toThrow(
      "invalid key",
    );
    expect(state.probe).toHaveBeenCalledWith(
      expect.objectContaining({
        sourcePath: "/work/probe/hif_000000.nfs",
        knownInputPaths: ["/work/probe/hif_000000.nfs", "/work/probe/htk.bin"],
      }),
      expect.any(Function),
      undefined,
    );
    for (const cleanup of cleanups) expect(cleanup).toHaveBeenCalledOnce();
    const requests = io.stageSource.mock.calls.map(([request]) => request);
    expect(requests).toHaveLength(2);
    expect(requests.map(({ source }) => (source as File).name)).toEqual(["hif_000000.nfs", "htk.bin"]);
  });

  it("cleans partially staged companions when staging fails", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    const cleanup = vi.fn(async () => undefined);
    io.stageSource.mockResolvedValueOnce({
      cleanup,
      fileName: "hif_000000.nfs",
      filePath: "/work/group/hif_000000.nfs",
      size: 1,
    });
    io.stageSource.mockRejectedValueOnce(new Error("sidecar staging failed"));
    await expect(
      runtime.extract?.({
        source: new File(["main"], "hif_000000.nfs"),
        companionFiles: [new File(["key"], "htk.bin")],
        entries: [],
        extractAll: true,
      }),
    ).rejects.toThrow("sidecar staging failed");
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("cleans every companion when extraction fails", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    const files = [new File(["main"], "hif_000000.nfs"), new File(["key"], "htk.bin")] as const;
    const stagedFiles = files.map((file) => ({
      cleanup: vi.fn(async () => undefined),
      fileName: file.name,
      filePath: `/work/group/${file.name}`,
    }));
    const cleanups = stagedFiles.map((file) => file.cleanup);
    state.staged.push(...stagedFiles);
    state.extractAll.mockRejectedValueOnce(new Error("decode failed"));
    await expect(
      runtime.extract?.({ source: files[0], companionFiles: [files[1]], entries: [], extractAll: true }),
    ).rejects.toThrow("decode failed");
    for (const cleanup of cleanups) expect(cleanup).toHaveBeenCalledOnce();
  });

  it("requires File inputs and unique basenames for companion extraction", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    await expect(
      runtime.extract?.({ source: "input.nfs", companionFiles: [new File(["key"], "htk.bin")], entries: [] }),
    ).rejects.toThrow("requires a File");
    await expect(
      runtime.extract?.({
        source: new File(["main"], "hif_000000.nfs"),
        companionFiles: [new File(["other"], "HIF_000000.NFS")],
        entries: [],
      }),
    ).rejects.toThrow("Duplicate");
    expect(io.stageSource).not.toHaveBeenCalled();
  });

  it("stages path, file, and array-buffer archive entry sources", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    const entryFile = new File(["file contents"], "file.bin");
    const result = await runtime.create?.({
      entries: [
        { fileName: "existing.bin", filePath: "/work/existing.bin" },
        { fileName: "file.bin", file: entryFile },
        { fileName: "buffer.bin", arrayBuffer: new ArrayBuffer(4) },
      ],
      format: "zip",
      options: { outputName: "sources.zip" },
    } as never);
    expect(result?.output.fileName).toBe("output.bin");
    expect(io.stageSource).toHaveBeenCalledTimes(3);
    expect(io.stageSource).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ fallbackFileName: "existing.bin", source: "/work/existing.bin" }),
    );
    expect(io.stageSource).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ fallbackFileName: "file.bin", source: entryFile }),
    );
    expect(io.stageSource).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ fallbackFileName: "buffer.bin", source: expect.any(File) }),
    );
  });

  it.each([true, false])(
    "preserves archive source precedence and byte snapshots with File available: %s",
    async (hasFile) => {
      const file = new File(["file"], "original.bin");
      const shared = new SharedArrayBuffer(4);
      const sharedBytes = new Uint8Array(shared);
      sharedBytes.set([1, 2, 3, 4]);
      const runtime = createBrowserArchiveRuntime(io as never);
      if (!hasFile) vi.stubGlobal("File", undefined);
      try {
        await runtime.create?.({
          entries: [
            { fileName: "path.bin", filePath: "/work/path.bin", file, text: "ignored" },
            { fileName: "file.bin", file, text: "ignored" },
            { fileName: "text.bin", text: "", u8array: sharedBytes },
            { fileName: "slice.bin", u8array: sharedBytes.subarray(1, 3), arrayBuffer: new ArrayBuffer(9) },
            { fileName: "empty.bin", u8array: new Uint8Array(), arrayBuffer: shared },
            { fileName: "shared.bin", arrayBuffer: shared },
          ],
          format: "zip",
        } as never);
        sharedBytes.fill(9);
        const sources = io.stageSource.mock.calls.map(([request]) => request.source);
        expect(sources.slice(0, 2)).toEqual(["/work/path.bin", file]);
        const blobs = sources.slice(2);
        const expected = [[], [2, 3], [], [1, 2, 3, 4]];
        for (const [index, source] of blobs.entries()) {
          expect(source).toBeInstanceOf(Blob);
          if (!(source instanceof Blob)) throw new Error("Expected staged Blob");
          expect(Array.from(new Uint8Array(await source.arrayBuffer()))).toEqual(expected[index]);
          expect(source.type).toBe(index === 0 ? "text/plain" : "application/octet-stream");
        }
        if (hasFile)
          expect(blobs.map((source) => (source as File).name)).toEqual([
            "text.bin",
            "slice.bin",
            "empty.bin",
            "shared.bin",
          ]);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it.each([
    ["zip", undefined],
    ["zip", false],
    ["7z", undefined],
    ["7z", false],
    ["7z", true],
  ])("uses logical flat %s names for VFS-backed disc outputs (preservePaths: %s)", async (format, preservePaths) => {
    const runtime = createBrowserArchiveRuntime(io as never);
    const paths = ["/work/cue/disc [change].cue", "/work/patched/disc [change].cue"];
    for (const filePath of paths) {
      state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "disc [change].cue", filePath });
    }

    await runtime.create?.({
      entries: [
        { filename: "folder/disc [change].cue", filePath: paths[0] },
        { filename: "folder/disc [change].bin", filePath: paths[1] },
      ],
      format,
      options: { preservePaths },
    } as never);

    expect(state.compressionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        inputPaths: paths,
        entryNames: ["disc [change].cue", "disc [change].bin"],
      }),
      expect.any(Function),
      undefined,
    );
  });

  it.each([
    ["a/Night.cue", "b/Night.cue", ["a/Night.cue", "b/Night.cue"]],
    ["a/Night.cue", "b/Day.cue", ["Night.cue", "Day.cue"]],
  ])("keeps 7z folders only when %s and %s would share a name", async (first, second, entryNames) => {
    const runtime = createBrowserArchiveRuntime(io as never);

    await runtime.create?.({
      entries: [
        { filename: first, filePath: "/work/first" },
        { filename: second, filePath: "/work/second" },
      ],
      format: "7z",
      options: { preservePaths: true },
    } as never);

    expect(state.compressionCreate).toHaveBeenCalledWith(
      expect.objectContaining({ entryNames }),
      expect.any(Function),
      undefined,
    );
  });

  it.each(["zip", "7z"])("rejects unsafe logical %s names before dispatch", async (format) => {
    const runtime = createBrowserArchiveRuntime(io as never);
    await expect(
      runtime.create?.({
        entries: [{ filename: "../disc.bin", filePath: "/work/disc.bin" }],
        format,
      } as never),
    ).rejects.toThrow("unsafe relative path");
    expect(state.compressionCreate).not.toHaveBeenCalled();
  });

  it("passes aligned relative entry names when a zip preserves paths", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);

    await runtime.create?.({
      entries: [
        { filename: "folder/one.bin", filePath: "/work/source/one.bin" },
        { filename: "deeper/two.bin", filePath: "/work/source/two.bin" },
      ],
      format: "zip",
      options: { preservePaths: true },
    } as never);

    expect(state.compressionCreate).toHaveBeenCalledWith(
      expect.objectContaining({ entryNames: ["folder/one.bin", "deeper/two.bin"] }),
      expect.any(Function),
      undefined,
    );
  });

  it("stages archive entries and creates a zip with codec and size metadata", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    const result = await runtime.create?.({
      entries: [
        { fileName: "a.bin", text: "hello" },
        { fileName: "b.bin", u8array: new Uint8Array([1]) },
      ],
      format: "zip",
      options: { compression: "7z", zipCodec: "deflate", zipLevel: 6, outputName: "files.zip", threads: 2 },
    } as never);
    expect(result?.output.fileName).toBe("output.bin");
    expect(state.compressionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        codecs: "deflate:6",
        format: "zip",
        inputPaths: expect.any(Array),
        outputFileName: "files.zip",
        totalBytes: 20,
      }),
      expect.any(Function),
      undefined,
    );
    expect(io.stageSources).toHaveBeenCalledOnce();
    expect(io.stageSource).toHaveBeenCalledTimes(2);
  });

  it("extracts one selected entry directly and rejects ambiguous selections", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    state.staged.push({
      cleanup: vi.fn(async () => undefined),
      fileName: "weave.epub",
      filePath: "/work/weave.epub",
    });
    const result = await runtime.extract?.({
      source: { name: "weave.epub" },
      entries: ["game.bin"],
      options: { directExtract: true },
    } as never);
    expect(result?.outputs[0]).toMatchObject({ fileName: "game.bin", path: "/work/game.bin" });
    expect(state.extract).toHaveBeenCalledWith(
      expect.objectContaining({ noIgnore: true, noNestedExtract: true, select: ["game.bin"] }),
      expect.any(Function),
      undefined,
    );

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "weave.zip", filePath: "/work/weave.zip" });
    await expect(
      runtime.extract?.({ source: "weave.zip", entries: ["a", "b"], options: { directExtract: true } } as never),
    ).rejects.toThrow("exactly one selected entry");

    state.staged.push({
      cleanup: vi.fn(async () => undefined),
      fileName: "missing.zip",
      filePath: "/work/missing.zip",
    });
    state.extract.mockResolvedValueOnce({ fileName: "missing.bin" });
    await expect(
      runtime.extract?.({ source: "missing.zip", entries: ["missing.bin"], options: { directExtract: true } } as never),
    ).rejects.toThrow("no output path");
  });

  it("extracts every nested leaf once and preserves its relative path", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "weave.zip", filePath: "/work/weave.zip" });
    state.extractAll.mockResolvedValueOnce([
      { fileName: "one.bin", filePath: "/work/output-scope/folder/one.bin", size: 4 },
      { fileName: "two.txt", filePath: "/work/output-scope/deeper/two.txt", size: 5 },
    ]);

    const result = await runtime.extract?.({
      source: "weave.zip",
      entries: [],
      extractAll: true,
      options: { chdSplitBin: true },
    } as never);

    expect(state.extractAll).toHaveBeenCalledWith(
      expect.objectContaining({
        interactiveSelectionEnabled: false,
        noIgnore: true,
        splitBin: true,
      }),
      expect.any(Function),
      undefined,
    );
    expect(result?.outputs).toEqual([
      expect.objectContaining({ fileName: "one.bin", relativePath: "folder/one.bin" }),
      expect.objectContaining({ fileName: "two.txt", relativePath: "deeper/two.txt" }),
    ]);
  });

  it("descends patch and ROM payloads, preserving disc metadata and track naming", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "disc.chd", filePath: "/work/disc.chd" });
    state.ingest.mockResolvedValueOnce({
      assets: [],
      patches: [{ fileName: "patch.ips", leafPath: "/work/patch.ips", sizeBytes: 4 }],
    });
    const patchResult = await runtime.extract?.({
      source: "disc.chd",
      entries: ["patch.ips"],
      descendSinglePayload: true,
      format: "chd",
      options: { patchFilter: true },
    } as never);
    expect(patchResult?.outputs[0]).toMatchObject({ fileName: "patch.ips", path: "/work/patch.ips" });

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "disc.chd", filePath: "/work/disc.chd" });
    state.probe.mockResolvedValueOnce({ entries: [{ filename: "disc.cue" }] });
    state.ingest.mockResolvedValueOnce({
      assets: [
        {
          checksums: {},
          checksumVariants: [],
          fileName: "disc (Track 1).bin",
          path: "/work/track1.bin",
          sizeBytes: 11,
          trackNumber: 1,
        },
        {
          checksums: { CRC32: "ab" },
          checksumVariants: [],
          cueText: "FILE",
          discGroupId: "disc",
          fileName: "disc.cue",
          gdiText: "",
          kind: "cue",
          path: "/work/disc.cue",
          sizeBytes: 5,
        },
        {
          checksums: { CRC32: "cd" },
          checksumVariants: [],
          fileName: "disc (Track 2).bin",
          path: "/work/track2.bin",
          sizeBytes: 12,
          trackNumber: 2,
        },
      ],
      patches: [],
    });
    const romResult = await runtime.extract?.({
      source: "disc.chd",
      entries: [],
      descendSinglePayload: true,
      format: "chd",
      options: { chdSplitBin: true },
    } as never);
    expect(romResult?.outputs).toHaveLength(3);
    expect(romResult?.outputs[0]).toMatchObject({ fileName: "disc.bin" });
    expect(io.createWorkerOutput).toHaveBeenCalledWith(
      expect.objectContaining({ cueText: "FILE", discGroupId: "disc" }),
      expect.any(String),
      expect.any(String),
    );
  });

  it("extracts and probes regular archive entries, including missing-output errors", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "one.zip", filePath: "/work/one.zip" });
    state.ingest.mockResolvedValueOnce({
      assets: [{ checksums: { CRC32: "aa" }, fileName: "game.bin", path: "/work/game.bin", sizeBytes: 8 }],
      patches: [],
    });
    const result = await runtime.extract?.({ source: "one.zip", entries: ["game.bin"], options: {} } as never);
    expect(result?.outputs[0]).toMatchObject({ fileName: "game.bin", path: "/work/game.bin" });

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "empty.zip", filePath: "/work/empty.zip" });
    state.ingest.mockResolvedValueOnce({ assets: [], patches: [] });
    state.fallbackAvailable = false;
    await expect(
      runtime.extract?.({ source: "empty.zip", entries: ["missing.bin"], options: {} } as never),
    ).rejects.toThrow("Archive entry was not extracted");

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "one.zip", filePath: "/work/one.zip" });
    await expect(runtime.probe?.({ source: "one.zip", options: { romFilter: true } } as never)).resolves.toEqual({
      entries: [{ filename: "game.bin" }],
    });
  });

  it("normalizes zip-like aliases and uses a VFS fallback output", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    const epub = new File(["archive"], "weave.epub");
    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "weave.zip", filePath: "/work/weave.zip" });
    state.probe.mockResolvedValueOnce({ entries: [] });
    await expect(runtime.probe?.({ source: epub } as never)).resolves.toEqual({ entries: [] });
    expect(io.stageSource).toHaveBeenCalledWith(expect.objectContaining({ source: expect.any(File) }));
    const stagedAlias = io.stageSource.mock.calls[0]?.[0]?.source as File;
    expect(stagedAlias.name).toBe("weave.zip");

    const wrapped = { source: new File(["wrapped"], "wrapped.epub") };
    state.staged.push({
      cleanup: vi.fn(async () => undefined),
      fileName: "wrapped.zip",
      filePath: "/work/wrapped.zip",
    });
    state.probe.mockResolvedValueOnce({ entries: [] });
    await expect(runtime.probe?.({ source: wrapped } as never)).resolves.toEqual({ entries: [] });
    expect(io.stageSource.mock.calls[1]?.[0]?.source).toMatchObject({
      fileName: "wrapped.zip",
      name: "wrapped.zip",
      source: wrapped.source,
    });

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "weave.zip", filePath: "/work/weave.zip" });
    state.ingest.mockResolvedValueOnce({ assets: [], patches: [] });
    await expect(
      runtime.extract?.({ source: epub, entries: ["fallback.bin"], options: {} } as never),
    ).resolves.toMatchObject({
      outputs: [expect.objectContaining({ path: "/work/output-scope/fallback.bin" })],
    });
  });

  it("validates all archive entry data before staging any source", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    await expect(
      runtime.create?.({
        entries: [{ fileName: "valid.bin", text: "valid" }, { fileName: "missing.bin" }],
        format: "zip",
      }),
    ).rejects.toThrow("Archive entry data was not provided: missing.bin");
    expect(io.stageSource).not.toHaveBeenCalled();
    expect(state.compressionCreate).not.toHaveBeenCalled();
  });

  it("reports staging, descend, and storage failures with emitted context", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    const stagedEntry = { cleanup: vi.fn(async () => undefined), fileName: "entry.bin", filePath: "/work/entry.bin" };
    io.stageSource.mockResolvedValueOnce(stagedEntry);
    io.stageSource.mockRejectedValueOnce(new Error("second entry staging failed"));
    await expect(
      runtime.create?.({
        entries: [
          { fileName: "entry.bin", text: "ok" },
          { fileName: "second.bin", text: "also valid" },
        ],
        format: "zip",
        options: {},
      } as never),
    ).rejects.toThrow("second entry staging failed");
    expect(stagedEntry.cleanup).toHaveBeenCalledTimes(1);

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "disc.chd", filePath: "/work/disc.chd" });
    state.probe.mockRejectedValueOnce(new Error("probe failed"));
    state.ingest.mockResolvedValueOnce({
      assets: [{ checksums: {}, checksumVariants: [], fileName: "game.bin", path: "/work/game.bin", sizeBytes: 8 }],
      patches: [],
    });
    await expect(
      runtime.extract?.({
        source: "disc.chd",
        entries: ["game.bin"],
        descendSinglePayload: true,
        options: { chdSplitBin: true, extractChecksumAlgorithms: [" MD5 ", "", "SHA1"] },
      } as never),
    ).resolves.toMatchObject({ outputs: [expect.objectContaining({ fileName: "game.bin" })] });
    expect(state.ingest).toHaveBeenLastCalledWith(
      expect.objectContaining({ checksumAlgorithms: ["md5", "sha1"], splitBin: false }),
      expect.any(Function),
      undefined,
    );

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "broken.chd", filePath: "/work/broken.chd" });
    state.ingest.mockRejectedValueOnce(new Error("descend failed"));
    await expect(
      runtime.extract?.({ source: "broken.chd", entries: [], descendSinglePayload: true, options: {} } as never),
    ).rejects.toThrow("descend failed");
  });

  it("maps patch leaves and includes emitted names in a missing-output error", async () => {
    const runtime = createBrowserArchiveRuntime(io as never);
    state.staged.push({
      cleanup: vi.fn(async () => undefined),
      fileName: "patches.zip",
      filePath: "/work/patches.zip",
    });
    state.ingest.mockResolvedValueOnce({
      assets: [],
      patches: [{ leafPath: "/work/patch.ips", sizeBytes: 4 }],
    });
    await expect(
      runtime.extract?.({
        source: "patches.zip",
        entries: ["patch.ips"],
        options: { extractChecksumAlgorithms: [" CRC32 ", "", "MD5"] },
      } as never),
    ).resolves.toMatchObject({ outputs: [expect.objectContaining({ path: "/work/patch.ips" })] });

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "empty.zip", filePath: "/work/empty.zip" });
    state.ingest.mockResolvedValueOnce({
      assets: [],
      patches: [{ leafPath: "/work/unlabeled.bin", sizeBytes: 3 }],
    });
    state.fallbackAvailable = false;
    await expect(
      runtime.extract?.({ source: "empty.zip", entries: ["missing.bin"], options: {} } as never),
    ).rejects.toThrow("emitted: unlabeled.bin");

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "failed.zip", filePath: "/work/failed.zip" });
    state.ingest.mockRejectedValueOnce(new Error("storage exhausted"));
    await expect(
      runtime.extract?.({ source: "failed.zip", entries: ["game.bin"], options: {} } as never),
    ).rejects.toThrow("storage exhausted");
  });
});

describe("browser CHD runtime", () => {
  it("maps every supported CHD source mode to its Rust format", async () => {
    const runtime = createBrowserChdRuntime(io as never);
    for (const mode of ["cd", "gd", "dvd", "raw", "hd", "av", "ld", "unknown"]) {
      await expect(
        runtime.createChd({ source: `game-${mode}.bin`, fileName: `game-${mode}.bin`, mode } as never),
      ).resolves.toMatchObject({ path: "/work/output.bin" });
    }
    expect(state.compressionCreate.mock.calls.map(([request]) => (request as { format: string }).format)).toEqual([
      "chd-cd",
      "chd-gd",
      "chd-dvd",
      "chd-raw",
      "chd-hd",
      "chd-av",
      "chd-av",
      "chd",
    ]);
  });

  it("rewrites a cue to a staged track and passes the selected CHD format", async () => {
    const runtime = createBrowserChdRuntime(io as never);
    const cue = { filePath: "/work/input.cue", fileName: "input.cue", cleanup: vi.fn(async () => undefined) };
    const track = { filePath: "/work/staged-track.bin", fileName: "track.bin", cleanup: vi.fn(async () => undefined) };
    state.staged.push(cue, track);
    state.virtualSources.set("/work/input.cue", new TextEncoder().encode('FILE "track.bin" BINARY'));
    const result = await runtime.createChd({
      source: "input.cue",
      fileName: "input.cue",
      imageFiles: [{ fileName: "track.bin", source: "track.bin" }],
      mode: "cd",
      outputName: "game.chd",
      compressionCodecs: ["lzma"],
    } as never);
    expect(result).toMatchObject({ fileName: "game.chd", path: "/work/output.bin" });
    expect(state.compressionCreate.mock.calls[0]?.[0]).toMatchObject({
      format: "chd-cd",
      inputPaths: ["/work/input.cue"],
      outputFileName: "game.chd",
    });
    expect(state.updatedVirtual).toHaveLength(1);
  });

  it("resolves every CUE track to its staged path without changing the disc layout", async () => {
    const runtime = createBrowserChdRuntime(io as never);
    const cueText =
      'REM keep this comment\r\nFILE "tracks/TRACK1.BIN" BINARY\r\n  TRACK 01 MODE1/2352\r\n    INDEX 01 00:00:00\r\n' +
      "FILE tracks\\\\TRACK2.BIN BINARY\r\n  TRACK 02 AUDIO\r\n    INDEX 01 00:00:00\r\n";
    state.virtualSources.set("/work/input.cue", new Blob([cueText]));
    state.staged.push(
      { filePath: "/work/input.cue", fileName: "input.cue", cleanup: vi.fn(async () => undefined) },
      { filePath: "/work/track2-2.bin", fileName: "track2.bin", cleanup: vi.fn(async () => undefined) },
      { filePath: "/work/track1-3.bin", fileName: "track1.bin", cleanup: vi.fn(async () => undefined) },
    );
    await runtime.createChd({
      source: "input.cue",
      fileName: "input.cue",
      imageFiles: [
        { fileName: "track2.bin", source: "track2.bin" },
        { fileName: "track1.bin", source: "track1.bin" },
      ],
      mode: "cd",
    } as never);
    const updated = state.updatedVirtual[0]?.source as Blob;
    expect(await updated.text()).toBe(
      cueText
        .replace('"tracks/TRACK1.BIN"', '"/work/track1-3.bin"')
        .replace("tracks\\\\TRACK2.BIN", '"/work/track2-2.bin"'),
    );
    expect(state.compressionCreate.mock.calls[0]?.[0]).toMatchObject({
      inputPaths: ["/work/input.cue"],
      knownInputPaths: ["/work/input.cue", "/work/track2-2.bin", "/work/track1-3.bin"],
    });
  });

  it("compresses a GD-ROM cue from a private copy so a stale sibling .gdi cannot shadow it", async () => {
    const runtime = createBrowserChdRuntime(io as never);
    state.virtualSources.set("/work/disc.cue", new Blob(['FILE "track.bin" BINARY\nREM HIGH-DENSITY AREA\n']));
    state.staged.push(
      { filePath: "/work/disc.cue", fileName: "disc.cue", cleanup: vi.fn(async () => undefined) },
      { filePath: "/work/track-2.bin", fileName: "track.bin", cleanup: vi.fn(async () => undefined) },
    );
    await runtime.createChd({
      source: "disc.cue",
      fileName: "disc.cue",
      imageFiles: [{ fileName: "track.bin", source: "track.bin" }],
      mode: "gd",
    } as never);
    expect(state.compressionCreate.mock.calls[0]?.[0]).toMatchObject({
      format: "chd-gd",
      inputPaths: ["/work/output-scope/disc.cue"],
      knownInputPaths: expect.arrayContaining(["/work/track-2.bin"]),
    });
  });

  it("rewrites GDI track paths and keeps every staged track visible to the guest", async () => {
    const runtime = createBrowserChdRuntime(io as never);
    const text = '2\r\n1 0 4 2352 "tracks/track 01.bin" 0\r\n2 45000 4 2352 track02.bin 128\r\n';
    state.virtualSources.set("/work/disc.gdi", new Blob([text]));
    state.staged.push(
      { filePath: "/work/disc.gdi", fileName: "disc.gdi", cleanup: vi.fn(async () => undefined) },
      { filePath: "/work/track01-2.bin", fileName: "track 01.bin", cleanup: vi.fn(async () => undefined) },
      { filePath: "/work/track02-3.bin", fileName: "track02.bin", cleanup: vi.fn(async () => undefined) },
    );
    await runtime.createChd({
      source: "disc.gdi",
      fileName: "disc.gdi",
      mode: "gd",
      imageFiles: [
        { fileName: "track 01.bin", source: "a" },
        { fileName: "track02.bin", source: "b" },
      ],
    } as never);
    expect(state.compressionCreate.mock.calls[0]?.[0]).toMatchObject({
      format: "chd-gd",
      inputPaths: ["/work/disc.gdi"],
      knownInputPaths: ["/work/disc.gdi", "/work/track01-2.bin", "/work/track02-3.bin"],
    });
    const updated = state.updatedVirtual[0]?.source as Blob | undefined;
    expect(await updated?.text()).toBe(
      text.replace('"tracks/track 01.bin"', '"/work/track01-2.bin"').replace("track02.bin", '"/work/track02-3.bin"'),
    );
  });

  it("reads virtual and OPFS cue sources and hydrates their sidecars", async () => {
    const runtime = createBrowserChdRuntime(io as never);
    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "blob.cue", filePath: "/work/blob.cue" });
    state.virtualSources.set("/work/blob.cue", new Blob(['FILE "track.bin" BINARY']));
    await expect(
      runtime.createChd({ source: "blob.cue", fileName: "blob.cue", mode: "cd" } as never),
    ).resolves.toMatchObject({
      path: "/work/output.bin",
    });

    state.staged.push(
      { cleanup: vi.fn(async () => undefined), fileName: "opfs.cue", filePath: "/work/opfs.cue" },
      { cleanup: vi.fn(async () => undefined), fileName: "track.bin", filePath: "/work/track.bin" },
    );
    state.virtualSources.delete("/work/opfs.cue");
    await expect(
      runtime.createChd({
        source: "opfs.cue",
        fileName: "opfs.cue",
        imageFiles: [{ fileName: "track.bin", source: "track.bin" }],
        mode: "cd",
      } as never),
    ).resolves.toMatchObject({ path: "/work/output.bin" });

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "track.bin", filePath: "/work/track.bin" });
    state.virtualSources.set("/work/explicit.cue", new Uint8Array([70, 73, 76, 69]));
    await expect(
      runtime.createChd({
        source: "track.bin",
        fileName: "track.bin",
        cueFilePath: "/work/explicit.cue",
        mode: "cd",
      } as never),
    ).resolves.toMatchObject({ path: "/work/output.bin" });
  });

  it("extracts cue and split data outputs, and strips the primary track suffix", async () => {
    const runtime = createBrowserChdRuntime(io as never);
    expect(stripPrimaryChdTrackSuffix("game (Track 01).bin")).toBe("game.bin");
    state.staged.push({
      cleanup: vi.fn(async () => undefined),
      fileName: "game.chd",
      filePath: "/work/game.chd",
      virtual: true,
    });
    state.ingest.mockResolvedValueOnce({
      assets: [
        { fileName: "game.cue", kind: "cue", path: "/work/game.cue", sizeBytes: 3 },
        { checksums: { CRC32: "aa" }, fileName: "game (Track 01).bin", path: "/work/game1.bin", sizeBytes: 10 },
        { checksums: { CRC32: "bb" }, fileName: "game (Track 02).bin", path: "/work/game2.bin", sizeBytes: 11 },
      ],
    });
    const result = await runtime.extractChd({
      source: "game.chd",
      fileName: "game.chd",
      mode: "cd",
      splitBin: true,
      outputName: "selected.bin",
    } as never);
    expect(result.outputs).toHaveLength(3);
    expect(result.outputs.map((output: { fileName: string }) => output.fileName)).toContain("selected.bin");
    expect(result.outputs[1]).toMatchObject({ chdCuePath: "/work/game.cue" });

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "disc.chd", filePath: "/work/disc.chd" });
    state.ingest.mockResolvedValueOnce({
      assets: [{ fileName: "disc (Track 01).bin", path: "/work/track1.bin", sizeBytes: 10 }],
    });
    await expect(
      runtime.extractChd({ source: "disc.chd", fileName: "disc.chd", mode: "cd", splitBin: true } as never),
    ).resolves.toMatchObject({ outputs: [expect.objectContaining({ fileName: "disc.bin" })] });

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "disc.chd", filePath: "/work/disc.chd" });
    state.ingest.mockResolvedValueOnce({
      assets: [{ fileName: "disc.bin", path: "/work/disc.bin", sizeBytes: 10 }],
    });
    await expect(
      runtime.extractChd({
        source: "disc.chd",
        fileName: "disc.chd",
        mode: "dvd",
        outputName: "single.bin",
        splitBin: false,
      } as never),
    ).resolves.toMatchObject({ outputs: [expect.objectContaining({ fileName: "single.bin" })] });
  });

  it("cleans up and reports a CHD extraction with no output files", async () => {
    const runtime = createBrowserChdRuntime(io as never);
    const cleanup = vi.fn(async () => undefined);
    state.staged.push({ cleanup, fileName: "bad.chd", filePath: "/work/bad.chd" });
    state.ingest.mockResolvedValueOnce({ assets: [] });
    await expect(
      runtime.extractChd({ source: "bad.chd", fileName: "bad.chd", mode: "cd", splitBin: false } as never),
    ).rejects.toThrow("did not emit any output files");
    expect(cleanup).toHaveBeenCalled();
  });

  it("rejects pathless CHD outputs and disposes earlier outputs on failure", async () => {
    const runtime = createBrowserChdRuntime(io as never);
    state.staged.push({
      cleanup: vi.fn(async () => undefined),
      fileName: "pathless.chd",
      filePath: "/work/pathless.chd",
    });
    state.ingest.mockResolvedValueOnce({ assets: [{ fileName: "pathless.bin", path: "", sizeBytes: 4 }] });
    await expect(
      runtime.extractChd({ source: "pathless.chd", fileName: "pathless.chd", mode: "cd", splitBin: false } as never),
    ).rejects.toThrow("without a browser VFS path");

    const firstOutput = { dispose: vi.fn(async () => undefined) };
    io.createWorkerOutput.mockResolvedValueOnce(firstOutput).mockRejectedValueOnce(new Error("output closed"));
    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "broken.chd", filePath: "/work/broken.chd" });
    state.ingest.mockResolvedValueOnce({
      assets: [
        { checksums: {}, fileName: "one.bin", path: "/work/one.bin", sizeBytes: 4 },
        { checksums: {}, fileName: "two.bin", path: "/work/two.bin", sizeBytes: 5 },
      ],
    });
    await expect(
      runtime.extractChd({ source: "broken.chd", fileName: "broken.chd", mode: "cd", splitBin: false } as never),
    ).rejects.toThrow("output closed");
    expect(firstOutput.dispose).toHaveBeenCalledTimes(1);
  });
});

describe("browser disc format runtimes", () => {
  it("forwards the selected RVZ block size to the compression command", async () => {
    const runtime = createBrowserDiscFormatsRuntime(io as never);
    await runtime.createRvz({ source: "game.iso", fileName: "game.iso", outputName: "game.rvz", blockSize: "32768" });
    expect(state.compressionCreate.mock.calls[0]?.[0]).toMatchObject({
      format: "rvz",
      rvzBlockSize: "32768",
    });
  });

  it("creates RVZ and Z3DS outputs with format-specific defaults", async () => {
    const runtime = createBrowserDiscFormatsRuntime(io as never);
    await expect(
      runtime.createRvz({ source: "game.iso", fileName: "game.iso", compressionLevel: 5 } as never),
    ).resolves.toMatchObject({ path: "/work/output.bin" });
    await expect(
      runtime.createZ3ds({ source: "game.3ds", fileName: "game.3ds", compressionLevel: 2 } as never),
    ).resolves.toMatchObject({ path: "/work/output.bin" });
    expect(state.compressionCreate.mock.calls[0]?.[0]).toMatchObject({ format: "rvz" });
    expect(state.compressionCreate.mock.calls[1]?.[0]).toMatchObject({ format: "z3ds" });
  });

  it("extracts RVZ and Z3DS entries and fails fast on an unwritable RVZ path", async () => {
    const runtime = createBrowserDiscFormatsRuntime(io as never);
    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "game.rvz", filePath: "/work/game.rvz" });
    state.ingest.mockResolvedValueOnce({
      assets: [
        {
          checksums: { CRC32: "aa" },
          fileName: "game.iso",
          path: "/work/game.iso",
          sizeBytes: 20,
          platform: "GameCube",
        },
      ],
    });
    await expect(runtime.extractRvz({ source: "game.rvz", fileName: "game.rvz" } as never)).resolves.toMatchObject({
      fileName: "game.iso",
    });

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "game.z3ds", filePath: "/work/game.z3ds" });
    state.ingest.mockResolvedValueOnce({ assets: [{ fileName: "game.cci", path: "/work/game.cci", sizeBytes: 4 }] });
    await expect(runtime.extractZ3ds({ source: "game.z3ds", fileName: "game.z3ds" } as never)).resolves.toMatchObject({
      fileName: "game.cci",
    });

    state.staged.push({ cleanup: vi.fn(async () => undefined), fileName: "gone.rvz", filePath: "/work/gone.rvz" });
    state.ingest.mockRejectedValueOnce(new Error("createWritable failed"));
    await expect(runtime.extractRvz({ source: "gone.rvz", fileName: "gone.rvz" } as never)).rejects.toThrow(
      "RVZ OPFS extraction is not writable",
    );
  });
});
