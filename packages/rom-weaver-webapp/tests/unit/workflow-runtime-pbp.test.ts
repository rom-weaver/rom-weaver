import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  compressionCreate: vi.fn(),
  outputScopeCleanup: vi.fn(async () => undefined),
  staged: [] as Array<{ cleanup: ReturnType<typeof vi.fn>; fileName: string; filePath: string }>,
  created: [] as Array<{ cleanup: ReturnType<typeof vi.fn>; fileName: string; filePath: string }>,
  virtualSources: new Map<string, Blob | Uint8Array | ArrayBuffer>(),
  vfsFiles: new Map<string, Uint8Array>(),
  trace: vi.fn(),
}));

vi.mock("../../src/lib/compression/container-format-registry.ts", () => ({
  getRomSpecificExtractedFileName: (format: string, input: { fileName?: string }) =>
    `${String(input.fileName || "input").replace(/\.[^.]+$/u, "")}.${format === "chd" ? "bin" : "iso"}`,
  ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY: {
    chd: {
      pathPrefix: { create: "chd-image", extract: "chd-input", sidecar: "chd-track" },
      scope: "chd",
    },
    pbp: {
      pathPrefix: { create: "pbp-image", extract: "pbp-input", sidecar: "pbp-track" },
      scope: "pbp",
    },
  },
}));
vi.mock("../../src/lib/runtime/run-output-paths.ts", () => ({
  createRomWeaverOutputScope: vi.fn(() => ({
    cleanup: state.outputScopeCleanup,
    createOutputCleanups: vi.fn(async (paths: string[]) => paths.map(() => vi.fn(async () => undefined))),
    rootPath: "/work/output-scope",
    selectOutputPath: vi.fn((_dir: string, name: string) => `/work/output-scope/${name}`),
  })),
}));
vi.mock("../../src/lib/runtime/run-result-parsing.ts", () => ({
  romTypeFromEmittedFile: (entry: unknown) => (entry as { platform?: string })?.platform,
}));
vi.mock("../../src/lib/runtime/wasm-command-runtime.ts", () => ({
  invokeRomWeaverCompressionCreateWorker: state.compressionCreate,
  invokeRomWeaverIngestWorker: vi.fn(),
  normalizeCodecEntries: (value: unknown) => (Array.isArray(value) ? value : value ? [value] : []),
}));
vi.mock("../../src/lib/runtime/workflow-runtime-worker-helpers.ts", () => ({
  attachRomSpecificOutputMetadata: vi.fn(),
  createCompressionExtractResult: (outputs: unknown[]) => ({ outputs }),
}));
vi.mock("../../src/workers/protocol/browser-virtual-files.ts", () => ({
  getBrowserVirtualFileSource: (path: string) => state.virtualSources.get(path),
  updateBrowserVirtualFileSource: (path: string, source: Blob | Uint8Array | ArrayBuffer) => {
    state.virtualSources.set(path, source);
  },
}));
vi.mock("../../src/platform/browser/workflow-runtime-vfs-cleanup.ts", () => ({
  browserVfs: {
    stat: vi.fn(async (path: string) => {
      const bytes = state.vfsFiles.get(path);
      return bytes ? { size: bytes.byteLength } : null;
    }),
  },
  readTextFromBrowserVfs: vi.fn(async (path: string) => {
    const bytes = state.vfsFiles.get(path);
    return bytes ? new TextDecoder().decode(bytes) : "";
  }),
  writeTextToBrowserVfs: vi.fn(async (path: string, text: string) => {
    state.vfsFiles.set(path, new TextEncoder().encode(text));
  }),
}));
vi.mock("../../src/platform/browser/workflow-runtime-chd.ts", () => ({
  hydrateCueSidecars: vi.fn(async (cuePath: string, paths: string[]) => {
    paths.push(`/detail/${cuePath.split("/").pop()}`);
  }),
  isolateStagedCue: vi.fn(async (stagedCuePath: string, isolatedRoot: string) => {
    const isolatedPath = `${isolatedRoot}/${stagedCuePath.split("/").pop()}`;
    const source = state.virtualSources.get(stagedCuePath);
    const bytes = state.vfsFiles.get(stagedCuePath);
    const text =
      source instanceof Blob
        ? await source.text()
        : source
          ? new TextDecoder().decode(source)
          : bytes
            ? new TextDecoder().decode(bytes)
            : "";
    state.vfsFiles.set(isolatedPath, new TextEncoder().encode(text));
    return isolatedPath;
  }),
  pointSheetAtStagedTracks: vi.fn(async (sheetPath: string, tracks: Array<{ filePath: string }>) => {
    const source = state.virtualSources.get(sheetPath);
    const bytes = state.vfsFiles.get(sheetPath);
    const text =
      source instanceof Blob
        ? await source.text()
        : source
          ? new TextDecoder().decode(source)
          : bytes
            ? new TextDecoder().decode(bytes)
            : "";
    const rewritten = text.replace(/FILE "([^"]+)"/g, (_match, name: string) => {
      const track = tracks.find((entry) => entry.filePath.endsWith(`/${name}`));
      return track ? `FILE "${track.filePath}"` : `FILE "${name}"`;
    });
    if (state.virtualSources.has(sheetPath)) state.virtualSources.set(sheetPath, new Blob([rewritten]));
    else state.vfsFiles.set(sheetPath, new TextEncoder().encode(rewritten));
  }),
}));

const { createBrowserPbpRuntime } = await import("../../src/platform/browser/workflow-runtime-pbp.ts");
const { hydrateCueSidecars, isolateStagedCue, pointSheetAtStagedTracks } =
  await import("../../src/platform/browser/workflow-runtime-chd.ts");

const cleanup = () => vi.fn(async () => undefined);

const makeIo = () => {
  const stageOne = (request: { fallbackFileName: string; pathPrefix: string; source?: unknown; trace?: unknown }) => {
    const filePath = `/work/${request.pathPrefix}/${request.fallbackFileName}`;
    state.vfsFiles.set(filePath, new TextEncoder().encode(request.fallbackFileName));
    if (request.source instanceof Blob || request.source instanceof Uint8Array || request.source instanceof ArrayBuffer)
      state.virtualSources.set(filePath, request.source);
    const entry = { cleanup: cleanup(), fileName: request.fallbackFileName, filePath };
    state.created.push(entry);
    return entry;
  };
  return {
    createWorkerOutput: vi.fn(async (result: Record<string, unknown>, fallback: string) => ({
      ...result,
      fileName: result.fileName || fallback,
      path: "/work/out.pbp",
      size: 10,
    })),
    stageSource: vi.fn(async (request: Parameters<typeof stageOne>[0]) => stageOne(request)),
    stageSources: vi.fn(async (requests: Array<Parameters<typeof stageOne>[0]>) => requests.map(stageOne)),
  };
};

const disc = (name: string, track: File) => ({
  fileName: `${name}.cue`,
  imageFiles: [{ fileName: track.name, source: track }],
  sheet: new File([`FILE "${track.name}" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n`], `${name}.cue`),
});

beforeEach(() => {
  vi.clearAllMocks();
  state.staged = [];
  state.created = [];
  state.virtualSources.clear();
  state.vfsFiles.clear();
  state.compressionCreate.mockImplementation(async (request: Record<string, unknown>) => ({
    fileName: request.outputFileName,
    filePath: "/work/out.pbp",
    size: 10,
  }));
});

describe("browser PBP create runtime", () => {
  it("stages each disc in its own folder, rewrites duplicate track names, and hydrates known inputs", async () => {
    const io = makeIo();
    const runtime = createBrowserPbpRuntime(io as never);
    const track1 = new File([new Uint8Array(2352)], "track.bin");
    const track2 = new File([new Uint8Array(2352)], "track.bin");
    const result = await runtime.createPbp?.({
      compressionProfile: "max",
      discs: [disc("disc1", track1), disc("disc2", track2)],
      fileName: "disc1.cue",
      outputName: "game.pbp",
      source: disc("disc1", track1).sheet,
    } as never);

    expect(result?.fileName).toBe("game.pbp");
    expect(io.stageSource).toHaveBeenCalledTimes(2);
    expect(io.stageSource.mock.calls.map(([request]) => request.pathPrefix)).toEqual(["pbp-image-1", "pbp-image-2"]);
    expect(io.stageSources.mock.calls.map(([requests]) => requests.map((request) => request.pathPrefix))).toEqual([
      ["pbp-track-1-1"],
      ["pbp-track-2-1"],
    ]);
    expect(isolateStagedCue).toHaveBeenCalledTimes(2);
    expect(pointSheetAtStagedTracks).toHaveBeenCalledTimes(2);
    expect(hydrateCueSidecars).toHaveBeenCalledTimes(2);
    expect(state.compressionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        format: "pbp",
        inputPaths: ["/work/output-scope/disc-1/disc1.cue", "/work/output-scope/disc-2/disc2.cue"],
        levelProfile: "max",
        outputFileName: "game.pbp",
      }),
      undefined,
      undefined,
    );
    const request = state.compressionCreate.mock.calls[0]?.[0] as {
      knownInputPaths: string[];
    };
    expect(request.knownInputPaths).toEqual(
      expect.arrayContaining([
        "/work/pbp-image-1/disc1.cue",
        "/work/pbp-image-2/disc2.cue",
        "/work/pbp-track-1-1/track.bin",
        "/work/pbp-track-2-1/track.bin",
        "/work/output-scope/disc-1/disc1.cue",
        "/work/output-scope/disc-2/disc2.cue",
      ]),
    );
    expect(state.vfsFiles.get("/work/output-scope/disc-1/disc1.cue")).toEqual(
      new TextEncoder().encode(
        'FILE "/work/pbp-track-1-1/track.bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n',
      ),
    );
    expect(state.vfsFiles.get("/work/output-scope/disc-2/disc2.cue")).toEqual(
      new TextEncoder().encode(
        'FILE "/work/pbp-track-2-1/track.bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n',
      ),
    );
    expect(state.outputScopeCleanup).toHaveBeenCalledOnce();
    for (const entry of state.created) expect(entry.cleanup).toHaveBeenCalledOnce();
  });

  it("cleans up staged inputs and the output scope when the worker fails", async () => {
    const io = makeIo();
    const runtime = createBrowserPbpRuntime(io as never);
    state.compressionCreate.mockRejectedValueOnce(new Error("pbp failed"));
    await expect(
      runtime.createPbp?.({
        discs: [disc("disc1", new File([new Uint8Array(2352)], "track.bin"))],
        fileName: "disc1.cue",
        outputName: "game.pbp",
        source: disc("disc1", new File([new Uint8Array(2352)], "track.bin")).sheet,
      } as never),
    ).rejects.toThrow("pbp failed");
    expect(state.outputScopeCleanup).toHaveBeenCalledOnce();
    expect(state.created.length).toBeGreaterThan(0);
    for (const entry of state.created) expect(entry.cleanup).toHaveBeenCalledOnce();
  });

  it("cleans the staged sheet when staging its tracks fails", async () => {
    const io = makeIo();
    io.stageSources.mockRejectedValueOnce(new Error("track staging failed"));
    const runtime = createBrowserPbpRuntime(io as never);
    await expect(
      runtime.createPbp?.({
        discs: [disc("disc1", new File([new Uint8Array(2352)], "track.bin"))],
        fileName: "disc1.cue",
        outputName: "game.pbp",
        source: disc("disc1", new File([new Uint8Array(2352)], "track.bin")).sheet,
      } as never),
    ).rejects.toThrow("track staging failed");
    expect(state.created[0]?.cleanup).toHaveBeenCalledOnce();
    expect(state.outputScopeCleanup).toHaveBeenCalledOnce();
  });
});
