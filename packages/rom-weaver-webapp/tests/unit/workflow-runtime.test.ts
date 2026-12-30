import { beforeEach, describe, expect, it, vi } from "vitest";
import { wrapPublicOutput } from "../../src/lib/output/index.ts";

const state = vi.hoisted(() => {
  const browserVfs = {
    getFile: vi.fn(async (path: string) => new File([`contents:${path}`], path.split("/").pop() || "entry.bin")),
    remove: vi.fn(async () => undefined),
  };
  const workerIo = {
    createWorkerOutput: vi.fn(async (input: Record<string, unknown>, fallbackFileName: string) => ({
      dispose: vi.fn(async () => undefined),
      fileName: input.fileName || fallbackFileName,
      path: input.filePath || "/work/output.bin",
      size: input.size || 0,
    })),
    stageSource: vi.fn(async (input: { fallbackFileName: string; pathPrefix: string }) => ({
      cleanup: vi.fn(async () => undefined),
      fileName: input.fallbackFileName,
      filePath: `/work/${input.pathPrefix}/${input.fallbackFileName}`,
      size: 12,
    })),
    stageSources: vi.fn(async (inputs: Array<{ fallbackFileName: string; pathPrefix?: string }>) =>
      inputs.map((input) => ({
        cleanup: vi.fn(async () => undefined),
        fileName: input.fallbackFileName,
        filePath: `/work/${input.pathPrefix || "staged"}/${input.fallbackFileName}`,
        size: 12,
      })),
    ),
    runPathWorkerToOutput: vi.fn(),
  };
  return {
    browserVfs,
    storageRequest: vi.fn(async () => ({ success: true })),
    weaveCreate: vi.fn(async () => ({ archivePath: "/work/result.zip", weavePath: "/work/result.json" })),
    weaveParse: vi.fn(async (_input: { extractDirPath: string }) => ({
      patchSources: [{ source: { extractedPath: "/work/extracted/patch.ips", kind: "extracted" } }],
      romSource: { extractedPath: "/work/extracted/game.bin", kind: "extracted" },
    })),
    configureSourcePrimitives: vi.fn(),
    loadHackLinks: vi.fn(async (): Promise<unknown> => undefined),
    createOutputFromBytes: vi.fn(async (_vfs: unknown, bytes: Uint8Array, fileName: string) => ({
      fileName,
      path: "/work/bytes.bin",
      size: bytes.byteLength,
    })),
    createOutputFromSource: vi.fn(async (_vfs: unknown, source: unknown, fileName: string) => ({
      fileName,
      path: "/work/source.bin",
      size: 4,
      source,
    })),
    createOutputFromVfs: vi.fn(
      async (_vfs: unknown, path: string, fileName: string, options: Record<string, unknown>) => ({
        dispose: vi.fn(async () => undefined),
        fileName,
        path,
        saveAs: vi.fn(async () => undefined),
        size: options.size || 8,
      }),
    ),
    createOutputScope: vi.fn(() => ({
      cleanup: vi.fn(async () => undefined),
      createOutputCleanups: vi.fn(async (paths: string[]) => paths.map(() => vi.fn(async () => undefined))),
      rootPath: "/work/output-scope",
      selectOutputPath: vi.fn((_directory: string, fileName: string) => `/work/output-scope/${fileName}`),
    })),
    createRuntimeIo: vi.fn(() => workerIo),
    createSharedCompression: vi.fn(() => ({ create: vi.fn(), extract: vi.fn(), probe: vi.fn() })),
    createSharedPatch: vi.fn(() => ({
      applyPatch: vi.fn(),
      createPatch: vi.fn(),
      createPatchCandidates: vi.fn(),
      validatePatch: vi.fn(),
    })),
    createSharedTrim: vi.fn(() => ({ run: vi.fn() })),
    abandonStalledDownloads: vi.fn(),
    download: vi.fn(async () => undefined),
    emitTrace: vi.fn(),
    identifyGroups: vi.fn(async () => ["nes"]),
    identifySelection: vi.fn(async (_hints: unknown, report: (platforms: string[]) => void) => {
      report(["NES"]);
      return { packs: [{ blob: new Blob(["identify"]), fileName: "nes.json" }] };
    }),
    identifySlugs: vi.fn((hints: { fileName?: string }) => (hints.fileName?.endsWith(".zip") ? ["nes"] : [])),
    ingest: vi.fn(async () => ({
      assets: [
        {
          checksums: { CRC32: "abcd" },
          fileName: "folder/game (Track 1).bin",
          path: "/work/output-scope/folder/game (Track 1).bin",
          sizeBytes: 15,
          trackNumber: 1,
        },
      ],
      patches: [{ fileName: "delta.ips", leafPath: "/work/output-scope/delta.ips", sizeBytes: 4 }],
    })),
    noteIoBatch: vi.fn(),
    outputBlob: vi.fn(async () => new Blob(["output"])),
    outputStorage: vi.fn(() => "opfs"),
    probe: vi.fn(async () => ({ entries: [{ filename: "game.bin" }], platform: "NES" })),
    registerCleanup: vi.fn((_file: object, cleanup: () => Promise<void>) => {
      let released = false;
      return vi.fn(async () => {
        if (!released) {
          released = true;
          await cleanup();
        }
      });
    }),
    removeSourceCleanup: vi.fn(),
    runtimePreload: vi.fn(() => ({ warmup: vi.fn() })),
    sourceAssert: vi.fn((source: unknown) => source),
    triggerWarmupPriority: vi.fn(),
    pauseWarmup: vi.fn(),
    resumeWarmup: vi.fn(),
    updateVirtual: vi.fn(),
    workerIo,
  };
});

vi.mock("../../src/lib/path-utils.ts", () => ({
  getPathBaseName: (path: string, fallback = "") =>
    String(path || fallback)
      .split(/[\\/]/u)
      .pop() || fallback,
}));
vi.mock("../../src/lib/logging.ts", () => ({
  createLogger: () => ({ debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }),
  emitTraceLog: state.emitTrace,
}));
vi.mock("../../src/lib/runtime/run-output-paths.ts", () => ({ createRomWeaverOutputScope: state.createOutputScope }));
vi.mock("../../src/lib/runtime/run-result-parsing.ts", () => ({
  romTypeFromEmittedFile: (asset: { platform?: string }) => asset.platform || "unknown",
}));
vi.mock("../../src/lib/runtime/source-normalization.ts", () => ({
  assertBrowserBinarySource: state.sourceAssert,
}));
vi.mock("../../src/lib/runtime/wasm-command-runtime.ts", () => ({
  invokeRomWeaverWeaveCreateWorker: state.weaveCreate,
  invokeRomWeaverWeaveParseWorker: state.weaveParse,
  invokeRomWeaverIngestWorker: state.ingest,
  runRomWeaverProbeWorker: state.probe,
  invokeRomWeaverCreatePatchCandidatesWorker: vi.fn(),
  invokeRomWeaverCreatePatchWorker: vi.fn(),
  invokeRomWeaverPatchApplyWorker: vi.fn(),
  invokeRomWeaverPatchValidateWorker: vi.fn(),
  invokeRomWeaverTrimWorker: vi.fn(),
}));
vi.mock("../../src/lib/runtime/workflow-runtime-core.ts", () => ({
  createRuntimePreload: state.runtimePreload,
  createSharedCompressionRuntime: state.createSharedCompression,
  createSharedPatchRuntime: state.createSharedPatch,
  createSharedTrimRuntime: state.createSharedTrim,
}));
vi.mock("../../src/storage/browser/browser-source-primitives.ts", () => ({
  configureBrowserSourcePrimitives: state.configureSourcePrimitives,
  registerBrowserSourceCleanup: state.registerCleanup,
}));
vi.mock("../../src/storage/vfs/path.ts", () => ({
  joinVfsPath: (...parts: string[]) => parts.join("/").replace(/\/+/gu, "/"),
}));
vi.mock("../../src/storage/vfs/path-id.ts", () => ({ createVfsPathId: () => "id-1" }));
vi.mock("../../src/storage/vfs/runtime-output.ts", () => ({
  createRuntimeOutputFromBytes: state.createOutputFromBytes,
  createRuntimeOutputFromSource: state.createOutputFromSource,
  createRuntimeOutputFromVfs: state.createOutputFromVfs,
  getRuntimeOutputStorage: state.outputStorage,
  readRuntimeOutputBlob: state.outputBlob,
}));
vi.mock("../../src/workers/rom-weaver/runner-control.ts", () => ({
  noteRomWeaverIoBatch: state.noteIoBatch,
  waitForRomWeaverShutdown: vi.fn(async () => undefined),
}));
vi.mock("../../src/workers/shared/worker-storage/storage-layout.ts", () => ({ WORKER_OPFS_MOUNTPOINT: "/work" }));
vi.mock("../../src/platform/browser/browser-download.ts", () => ({ triggerBrowserDownload: state.download }));
vi.mock("../../src/platform/browser/browser-runtime-vfs.ts", () => ({
  createBrowserRuntimeVfsIo: state.createRuntimeIo,
}));
vi.mock("../../src/platform/browser/workflow-runtime-archive.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/platform/browser/workflow-runtime-archive.ts")>()),
  createBrowserArchiveRuntime: vi.fn(() => ({ create: vi.fn(), extract: vi.fn(), probe: vi.fn() })),
}));
vi.mock("../../src/platform/browser/workflow-runtime-chd.ts", () => ({
  createBrowserChdRuntime: vi.fn(() => ({})),
  stripPrimaryChdTrackSuffix: (name: string) => name.replace(/ \(Track 1\)/u, ""),
}));
vi.mock("../../src/platform/browser/workflow-runtime-disc-formats.ts", () => ({
  createBrowserDiscFormatsRuntime: vi.fn(() => ({})),
}));
vi.mock("../../src/platform/browser/workflow-runtime-vfs-cleanup.ts", () => ({ browserVfs: state.browserVfs }));
vi.mock("../../src/workers/protocol/browser-opfs-worker-client.ts", () => ({
  requestBrowserOpfsStorage: state.storageRequest,
}));
vi.mock("../../src/platform/browser/identify-packs.ts", () => ({
  abandonStalledIdentifyDownloads: state.abandonStalledDownloads,
  identifyGroupIdsForHints: state.identifyGroups,
  loadIdentifyHackLinks: state.loadHackLinks,
  loadIdentifyPackSelection: state.identifySelection,
  selectIdentifySlugs: state.identifySlugs,
}));
vi.mock("../../src/webapp/pwa/offline-warmup-client.ts", () => ({
  bumpOfflineWarmupPriority: state.triggerWarmupPriority,
  pauseOfflineWarmup: state.pauseWarmup,
  resumeOfflineWarmup: state.resumeWarmup,
}));

const { browserRuntime, createBrowserRuntime } = await import("../../src/platform/browser/workflow-runtime.ts");

beforeEach(() => {
  vi.clearAllMocks();
  state.probe.mockResolvedValue({ entries: [{ filename: "game.bin" }], platform: "NES" });
  state.identifySlugs.mockImplementation((hints: { fileName?: string }) =>
    hints.fileName?.endsWith(".zip") ? ["nes"] : [],
  );
  state.identifySelection.mockResolvedValue({ packs: [{ blob: new Blob(["identify"]), fileName: "nes.json" }] });
  state.ingest.mockResolvedValue({
    assets: [
      {
        checksums: { CRC32: "abcd" },
        fileName: "folder/game (Track 1).bin",
        path: "/work/output-scope/folder/game (Track 1).bin",
        sizeBytes: 15,
        trackNumber: 1,
      },
    ],
    patches: [{ fileName: "delta.ips", leafPath: "/work/output-scope/delta.ips", sizeBytes: 4 }],
  });
});

describe("browser workflow runtime construction and outputs", () => {
  it("constructs the browser adapter and delegates output creation and IO batches", async () => {
    const runtime = createBrowserRuntime();
    expect(runtime).toMatchObject({ name: "browser", sidecars: {}, useBlobOutput: true });
    expect(state.configureSourcePrimitives).toHaveBeenCalled();
    expect(state.createRuntimeIo).toHaveBeenCalledWith({ mountPoint: "/work", vfs: state.browserVfs });
    expect(runtime.binary.assertSource("source")).toBe("source");
    await runtime.output.createBytes(new Uint8Array([1, 2]), "bytes.bin");
    await runtime.output.createSource("source", "source.bin");
    expect(state.createOutputFromBytes).toHaveBeenCalledWith(state.browserVfs, new Uint8Array([1, 2]), "bytes.bin", {
      pathPrefix: "runtime-bytes",
    });
    expect(state.createOutputFromSource).toHaveBeenCalledWith(state.browserVfs, "source", "source.bin", {
      pathPrefix: "runtime-source",
    });
    void runtime.noteIoBatch({ bytes: 4 } as never);
    expect(state.noteIoBatch).toHaveBeenCalledWith({ bytes: 4 });
    expect(runtime.workerIo).toBe(state.workerIo);
  });

  it("routes public output saves to handles, named downloads, or the fallback download", async () => {
    const output = {
      fileName: "result.bin",
      path: "/work/result.bin",
      saveAs: vi.fn(async () => undefined),
      size: 7,
    };
    const handle = { createWritable: vi.fn() };
    await browserRuntime.publicOutput.saveAs(output as never, handle);
    await browserRuntime.publicOutput.saveAs(output as never, { fileName: " renamed.bin " });
    await browserRuntime.publicOutput.saveAs(output as never, { interactive: true });
    await browserRuntime.publicOutput.saveAs(output as never, null);
    await browserRuntime.publicOutput.saveAs(output as never, {});
    expect(output.saveAs).toHaveBeenCalledTimes(4);
    expect(output.saveAs).toHaveBeenNthCalledWith(1, handle);
    expect(output.saveAs).toHaveBeenNthCalledWith(2, { fileName: "renamed.bin", interactive: false });
    expect(output.saveAs).toHaveBeenNthCalledWith(3, { fileName: undefined, interactive: true });
    expect(output.saveAs).toHaveBeenNthCalledWith(4, undefined);
    expect(state.outputBlob).toHaveBeenCalledWith(output);
    expect(state.download).toHaveBeenCalledWith(expect.any(Blob), "result.bin");
    expect(browserRuntime.publicOutput.getSize(output as never)).toBe(7);
    expect(browserRuntime.publicOutput.getStorage(output as never)).toBe("opfs");
  });

  it("reports a public output save that saved nothing", async () => {
    const output = { fileName: "result.bin", saveAs: vi.fn(async () => false) };
    await expect(browserRuntime.publicOutput.saveAs(output as never, { interactive: true })).resolves.toBe(false);
    await expect(wrapPublicOutput(output as never, browserRuntime).saveAs({ interactive: true })).resolves.toBe(false);
  });
});

describe("browser ingest and weave runtime", () => {
  it("stages NFS companions in one directory and releases them after ingest fails", async () => {
    const source = new File(["NFS"], "HIF_000000.NFS");
    const key = new File([new Uint8Array(16)], "HTK.BIN");
    state.ingest.mockRejectedValueOnce(new Error("invalid NFS header"));
    await expect(browserRuntime.ingest.run({ source, companionFiles: [key], identify: false })).rejects.toThrow(
      "invalid NFS header",
    );
    const requests = state.workerIo.stageSources.mock.calls[0]?.[0];
    expect(requests?.map((request) => request.fallbackFileName)).toEqual(["hif_000000.nfs", "htk.bin"]);
    expect(new Set(requests?.map((request) => request.pathPrefix)).size).toBe(1);
    expect(state.ingest).toHaveBeenCalledWith(
      expect.objectContaining({
        knownInputPaths: expect.arrayContaining([
          expect.stringMatching(/\/hif_000000\.nfs$/),
          expect.stringMatching(/\/htk\.bin$/),
        ]),
      }),
      undefined,
      undefined,
    );
    const staged = await state.workerIo.stageSources.mock.results[0]?.value;
    for (const entry of staged || []) expect(entry.cleanup).toHaveBeenCalledOnce();
  });

  it("stages identify packs, annotates extracted members, and adopts outputs", async () => {
    const result = await browserRuntime.ingest.run({
      checksumAlgorithms: ["crc32"],
      fileName: "game.zip",
      identify: true,
      identifyAllRomEntries: true,
      interactiveSelectionEnabled: false,
      select: [],
      source: new Blob(["archive"]),
      splitBin: true,
    } as never);
    expect(result.outputs).toHaveLength(1);
    expect(result.outputs[0]).toMatchObject({
      fileName: "folder/game.bin",
      path: expect.stringContaining("folder/game"),
    });
    expect(result.patchOutputs[0]).toMatchObject({ fileName: "delta.ips" });
    expect(state.probe).toHaveBeenCalledWith(
      expect.objectContaining({ romFilter: true, sourcePath: expect.stringContaining("ingest-input") }),
      undefined,
      undefined,
    );
    expect(state.workerIo.stageSources).toHaveBeenCalledWith([
      expect.objectContaining({ fallbackFileName: "nes.json", scope: "checksum" }),
    ]);
    expect(state.workerIo.stageSource).toHaveBeenCalledWith(expect.objectContaining({ scope: "archive" }));
    expect(state.ingest).toHaveBeenCalledWith(
      expect.objectContaining({ select: ["game.bin"], checksumAlgorithms: ["crc32"], splitBin: true }),
      undefined,
      undefined,
    );
    expect(state.resumeWarmup).toHaveBeenCalled();
  });

  it("hands staged hack links to an identify run only when the caller asks for them", async () => {
    const identify = async (includeHackLinks: boolean) => {
      await browserRuntime.ingest.run({
        fileName: "game.zip",
        identify: true,
        includeHackLinks,
        source: new Blob(["archive"]),
      } as never);
      return state.ingest.mock.calls.at(-1)?.[0];
    };
    state.loadHackLinks.mockResolvedValue({ blob: new Blob(["{}"]), fileName: "rom-hack-links.json" });

    const asked = await identify(true);
    expect(asked?.hackLinksPath).toContain("rom-hack-links.json");
    expect(asked?.knownInputPaths).toContain(asked?.hackLinksPath);
    expect((await identify(false))?.hackLinksPath).toBeUndefined();
  });

  it.each(["rom.gz", "rom.xz", "rom.bz2", "rom.zst", "rom.lz4"])(
    "ingests extension-less wrapper %s under its own name and reports the payload name",
    async (fileName) => {
      state.ingest.mockResolvedValueOnce({
        assets: [{ checksums: {}, fileName: "rom", path: "/work/output-scope/rom", sizeBytes: 8 }],
        patches: [],
      });
      const result = await browserRuntime.ingest.run({
        fileName,
        identify: false,
        source: new File(["wrapped"], fileName),
      } as never);
      expect(state.workerIo.stageSource.mock.calls.at(-1)?.[0]).toMatchObject({ fallbackFileName: fileName });
      expect(state.ingest).toHaveBeenLastCalledWith(
        expect.objectContaining({ inputName: fileName }),
        undefined,
        undefined,
      );
      expect(result.outputs[0]).toMatchObject({ fileName: "rom" });
    },
  );

  it("continues ingest when probing and identify data fail, and cleans staged inputs", async () => {
    state.probe.mockRejectedValueOnce(new Error("probe failed"));
    state.identifySelection.mockRejectedValueOnce(new Error("packs offline"));
    const result = await browserRuntime.ingest.run({
      fileName: "unknown.bin",
      identify: true,
      source: "bytes",
    } as never);
    expect(result.identifyUnavailable).toBe("packs offline");
    expect(result.outputs).toHaveLength(1);
    expect(state.emitTrace).toHaveBeenCalledWith(
      expect.objectContaining({ namespace: "runtime:browser-workflow" }),
      "ROM identify probe failed; widening the identify pack selection",
      expect.objectContaining({ error: "probe failed" }),
    );
  });

  it.each([
    {
      label: "reports no outage when every ROM asset matched",
      assets: [
        { checksums: {}, fileName: "a.gba", identification: { matches: [], status: "matched" }, path: "/w/a.gba" },
      ],
      expected: undefined,
    },
    {
      label: "reports the skipped packs when a ROM asset is unknown",
      assets: [
        { checksums: {}, fileName: "a.gba", identification: { matches: [], status: "matched" }, path: "/w/a.gba" },
        { checksums: {}, fileName: "b.gba", identification: { matches: [], status: "unknown" }, path: "/w/b.gba" },
      ],
      expected: "Optional ROM identify pack is not available offline: Zeebo",
    },
    {
      label: "reports the skipped packs when no asset was identified",
      assets: [],
      expected: "Optional ROM identify pack is not available offline: Zeebo",
    },
    {
      label: "ignores a disc sheet beside matched tracks",
      assets: [
        { checksums: {}, fileName: "disc.cue", kind: "cue", path: "/w/disc.cue" },
        {
          checksums: {},
          fileName: "disc.bin",
          identification: { matches: [], status: "matched" },
          path: "/w/disc.bin",
        },
      ],
      expected: undefined,
    },
  ])("with loaded packs and skipped optional packs, $label", async ({ assets, expected }) => {
    state.identifySelection.mockResolvedValueOnce({
      packs: [{ blob: new Blob(["pack"]), fileName: "p.pack", platform: "Game Boy Advance" }],
      unavailableReason: "Optional ROM identify pack is not available offline: Zeebo",
    });
    state.ingest.mockResolvedValueOnce({ assets, patches: [] });
    const result = await browserRuntime.ingest.run({
      fileName: "pair.zip",
      identify: true,
      source: "bytes",
    } as never);
    expect(result.identifyUnavailable).toBe(expected);
  });

  it("keeps the offline warm-up held after the identify bound until the background download settles", async () => {
    vi.useFakeTimers();
    try {
      let release: (value: { packs: never[] }) => void = () => undefined;
      state.identifySelection.mockReturnValueOnce(
        new Promise((resolve) => {
          release = resolve;
        }),
      );
      const running = browserRuntime.ingest.run({
        fileName: "game.nes",
        identify: true,
        identifyBounded: true,
        source: "bytes",
      } as never);
      await vi.advanceTimersByTimeAsync(5000);
      const result = await running;
      expect(result.identifyUnavailable).toEqual(expect.any(String));
      expect(state.pauseWarmup).toHaveBeenCalledOnce();
      expect(state.resumeWarmup).not.toHaveBeenCalled();
      release({ packs: [] });
      await vi.advanceTimersByTimeAsync(0);
      expect(state.resumeWarmup).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops an Identify run that waits for a stalled download when it is cancelled", async () => {
    state.identifySelection.mockReturnValueOnce(new Promise(() => undefined));
    const cancel = new AbortController();
    const running = browserRuntime.ingest.run({
      fileName: "game.nes",
      identify: true,
      identifyBounded: false,
      signal: cancel.signal,
      source: "bytes",
    } as never);
    await vi.waitFor(() => expect(state.identifySelection).toHaveBeenCalledOnce());
    expect(state.resumeWarmup).not.toHaveBeenCalled();
    cancel.abort();
    await running;
    expect(state.abandonStalledDownloads).toHaveBeenCalledOnce();
    expect(state.resumeWarmup).toHaveBeenCalledOnce();
  });

  it.each([
    ["succeeds", true],
    ["fails", false],
  ])("reports whether the timed-out identify load %s through identifyRetry", async (_label, succeeds) => {
    vi.useFakeTimers();
    try {
      let settle: (value: unknown) => void = () => undefined;
      let fail: (error: Error) => void = () => undefined;
      state.identifySelection.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          settle = resolve;
          fail = reject;
        }),
      );
      const running = browserRuntime.ingest.run({
        fileName: "game.nes",
        identify: true,
        identifyBounded: true,
        source: "bytes",
      } as never);
      await vi.advanceTimersByTimeAsync(5000);
      const result = await running;
      const outcome = vi.fn();
      void result.identifyRetry?.then(outcome);
      await vi.advanceTimersByTimeAsync(0);
      expect(outcome).not.toHaveBeenCalled();
      if (succeeds) settle({ packs: [] });
      else fail(new Error("pack download failed"));
      await vi.advanceTimersByTimeAsync(0);
      expect(outcome).toHaveBeenCalledWith(succeeds);
    } finally {
      vi.useRealTimers();
    }
  });

  it("hands ingest the original name, not the sanitized staged one", async () => {
    // Staging rewrites `:` to `_`, which would hide the `[crc32:..]` token from the engine.
    state.workerIo.stageSource.mockImplementationOnce(async (input: { pathPrefix: string }) => ({
      cleanup: vi.fn(async () => undefined),
      fileName: "hack [crc32_4af1a4bb].ips",
      filePath: `/work/${input.pathPrefix}/hack [crc32_4af1a4bb].ips`,
      size: 12,
    }));
    await browserRuntime.ingest.run({
      fileName: "hack [crc32:4af1a4bb].ips",
      identify: false,
      preserveNestedFormats: ["pbp"],
      source: new Blob(["patch"]),
    } as never);
    expect(state.ingest).toHaveBeenLastCalledWith(
      expect.objectContaining({ inputName: "hack [crc32:4af1a4bb].ips", preserveNestedFormats: ["pbp"] }),
      undefined,
      undefined,
    );
  });

  it("creates and parses weaves, then releases extracted members and their scope", async () => {
    const created = await browserRuntime.weave.create?.({
      weaveFileName: "exports/weave.zip",
      weaveRom: { fileName: "weave.rom", source: "weave" },
      noWeaveRom: true,
      outputName: "named",
      patches: [
        {
          author: "A",
          fileName: "fix.ips",
          input: { member: "disc/track01.bin", rom: true },
          optional: true,
          source: "patch",
          target: { member: "generated/track01.bin", patch: "first" },
        },
      ],
      rom: { fileName: "game.rom", source: "rom" },
      romMember: "disc/track01.bin",
    } as never);
    expect(created).toMatchObject({
      weaveOutput: { path: "/work/result.json" },
      archiveOutput: { path: "/work/result.zip" },
    });
    expect(state.weaveCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        weavePath: "/work/output-scope/weave.zip",
        noWeaveRom: true,
        patchInputs: [{ member: "disc/track01.bin", rom: true }],
        patchPaths: expect.any(Array),
        patchTargets: [{ member: "generated/track01.bin", patch: "first" }],
        romMember: "disc/track01.bin",
      }),
      undefined,
      undefined,
    );

    const parsed = await browserRuntime.weave.parse?.({ fileName: "weave.json", source: "weave" } as never);
    expect(parsed?.extractedFiles.size).toBe(2);
    expect(parsed?.extractedFiles.get("/work/extracted/game.bin")).toMatchObject({ name: "game.bin" });
    await parsed?.cleanup();
    expect(state.browserVfs.remove).toHaveBeenCalledWith("/work/extracted/game.bin");
    expect(state.browserVfs.remove).toHaveBeenCalledWith("/work/extracted/patch.ips");
    expect(state.storageRequest).toHaveBeenCalledWith({
      action: "remove",
      filePath: expect.stringContaining("weave-parse"),
    });
    state.storageRequest.mockClear();
    const { resetBrowserTransientOpfs } = await import("../../src/storage/browser/browser-opfs-cleanup.ts");
    await resetBrowserTransientOpfs();
    expect(state.storageRequest).not.toHaveBeenCalled();
  });

  it("removes failed weave parse scratch through the retrying storage worker", async () => {
    const error = new Error("weave parse failed");
    state.weaveParse.mockRejectedValueOnce(error);
    await expect(browserRuntime.weave.parse?.({ fileName: "weave.zip", source: "weave" } as never)).rejects.toBe(error);
    const extractDirPath = state.weaveParse.mock.calls.at(-1)?.[0]?.extractDirPath;
    expect(state.storageRequest).toHaveBeenCalledWith({ action: "remove", filePath: extractDirPath });
  });

  it("keeps a locked weave parse directory owned so Reset retries it", async () => {
    const { resetBrowserTransientOpfs } = await import("../../src/storage/browser/browser-opfs-cleanup.ts");
    const parsed = await browserRuntime.weave.parse?.({ fileName: "weave.zip", source: "weave" } as never);
    const extractDirPath = state.weaveParse.mock.calls.at(-1)?.[0]?.extractDirPath;
    state.storageRequest.mockResolvedValue({
      success: false,
      error: { name: "NoModificationAllowedError", message: "entry is locked" },
    } as never);
    try {
      await parsed?.cleanup();
      expect(state.storageRequest).toHaveBeenCalledWith({ action: "remove", filePath: extractDirPath });
      state.storageRequest.mockResolvedValue({ success: true });
      state.storageRequest.mockClear();
      await resetBrowserTransientOpfs();
      expect(state.storageRequest).toHaveBeenCalledWith({ action: "remove", filePath: extractDirPath });
    } finally {
      state.storageRequest.mockResolvedValue({ success: true });
    }
  });

  it("keeps a retained weave file in place after parse cleanup until its last owner releases it", async () => {
    const { registerBrowserSourceCleanup, releaseBrowserSource, retainBrowserSource } = await vi.importActual<
      typeof import("../../src/storage/browser/browser-source-primitives.ts")
    >("../../src/storage/browser/browser-source-primitives.ts");
    state.registerCleanup
      .mockImplementationOnce(registerBrowserSourceCleanup)
      .mockImplementationOnce(registerBrowserSourceCleanup);
    const parsed = await browserRuntime.weave.parse?.({ fileName: "weave.json", source: "weave" } as never);
    const extractDirPath = state.weaveParse.mock.calls.at(-1)?.[0]?.extractDirPath;
    const retained = parsed?.extractedFiles.get("/work/extracted/game.bin") as File;
    retainBrowserSource(retained);
    state.browserVfs.remove.mockClear();
    state.storageRequest.mockClear();

    await parsed?.cleanup();
    expect(state.browserVfs.remove).toHaveBeenCalledTimes(1);
    expect(state.browserVfs.remove).toHaveBeenCalledWith("/work/extracted/patch.ips");
    expect(state.storageRequest).not.toHaveBeenCalled();

    await releaseBrowserSource(retained);
    expect(state.browserVfs.remove).toHaveBeenCalledWith("/work/extracted/game.bin");
    expect(state.storageRequest).toHaveBeenCalledWith({ action: "remove", filePath: extractDirPath });
  });

  it("removes the weave parse directory on cleanup when nothing was extracted", async () => {
    state.weaveParse.mockResolvedValueOnce({ patchSources: [], romSource: undefined } as never);
    const parsed = await browserRuntime.weave.parse?.({ fileName: "weave.json", source: "weave" } as never);
    const extractDirPath = state.weaveParse.mock.calls.at(-1)?.[0]?.extractDirPath;
    state.storageRequest.mockClear();
    await parsed?.cleanup();
    expect(state.storageRequest).toHaveBeenCalledWith({ action: "remove", filePath: extractDirPath });
  });

  it("cleans a weave create failure after output creation", async () => {
    state.weaveCreate.mockRejectedValueOnce(new Error("weave failed"));
    await expect(browserRuntime.weave.create?.({ patches: [], rom: { source: "rom" } } as never)).rejects.toThrow(
      "weave failed",
    );
    expect(state.createOutputScope).toHaveBeenCalled();
  });
});
