import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBrowserDcpApply } from "../../src/platform/browser/workflow-runtime-dcp.ts";

const mocks = vi.hoisted(() => ({
  files: new Map<string, string>(),
  removeManagedOpfsPath: vi.fn(),
  runJson: vi.fn(),
}));
vi.mock("../../src/lib/runtime/wasm-command-shared.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/runtime/wasm-command-shared.ts")>()),
  relaySimpleProgress: () => undefined,
  runRomWeaverJson: mocks.runJson,
}));
vi.mock("../../src/platform/browser/workflow-runtime-vfs-cleanup.ts", () => ({
  readTextFromBrowserVfs: async (path: string) => mocks.files.get(path),
  writeTextToBrowserVfs: async (path: string, text: string) => mocks.files.set(path, text),
}));
vi.mock("../../src/workers/protocol/opfs-path.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/workers/protocol/opfs-path.ts")>()),
  removeManagedOpfsPath: mocks.removeManagedOpfsPath,
}));

const GDI = '2\n1 0 4 2352 track01.bin 0\n2 45000 4 2352 "track 03.bin" 0\n';
const CUE = 'FILE "disc.bin" BINARY\n  TRACK 01 MODE1/2352\nFILE "disc (Track 2).bin" BINARY\n  TRACK 02 AUDIO\n';

const setUp = (sheetName: string, sheetText: string, trackNames: string[], trackPaths: string[]) => {
  const paths = [`/staged/${sheetName}`, ...trackPaths, "/staged/fix.dcp"];
  mocks.files.set(`/staged/${sheetName}`, sheetText);
  const cleanups = paths.map(() => vi.fn(async () => undefined));
  const workerIo = {
    createWorkerOutput: vi.fn(async (output: { cleanup: () => Promise<void> }) => output),
    stageSources: vi.fn(async () => paths.map((filePath, index) => ({ cleanup: cleanups[index], filePath }))),
  };
  const source = (fileName: string) => ({ fileName, source: new File([], fileName) });
  const apply = (overrides: Record<string, unknown> = {}) =>
    createBrowserDcpApply(workerIo as never)({
      patch: { patchFile: new File([], "fix.dcp"), patchFileName: "fix.dcp" },
      sheet: source(sheetName),
      tracks: trackNames.map(source),
      ...overrides,
    } as never);
  return { apply, cleanups, workerIo };
};

const rebuilt = (path: string | undefined, size = 99) => ({
  events: [
    {
      details: {
        dcp_data_track: { path },
        emitted_files: [{ file_name: "dcp-rebuilt-track.bin", path: "/out/rebuilt.bin", size_bytes: size }],
        warnings: ["a file grew"],
      },
      status: "succeeded",
    },
  ],
  exitCode: 0,
  ok: true,
  stderr: "",
});

beforeEach(() => {
  mocks.files.clear();
  mocks.runJson.mockReset();
  mocks.removeManagedOpfsPath.mockReset().mockResolvedValue(undefined);
});

describe("applying a DCP patch in the browser", () => {
  it("points a copy of the GDI at the staged tracks and leaves the original alone", async () => {
    mocks.runJson.mockResolvedValue(rebuilt("/staged/b.bin"));
    const { apply } = setUp("game.gdi", GDI, ["track01.bin", "track 03.bin"], ["/staged/a.bin", "/staged/b.bin"]);
    await apply();
    const { args, type } = mocks.runJson.mock.calls[0]?.[0].args ?? {};
    expect(type).toBe("apply");
    expect(args).toMatchObject({ no_compress: true, patches: ["/staged/fix.dcp"] });
    expect(args.input).toMatch(/^\/work\/operations\/[0-9a-f-]+\/game\.gdi$/);
    expect(mocks.files.get(args.input)).toBe('2\n1 0 4 2352 "/staged/a.bin" 0\n2 45000 4 2352 "/staged/b.bin" 0\n');
    expect(mocks.files.get("/staged/game.gdi")).toBe(GDI);
  });

  it("finds a CUE track by the name it was extracted under", async () => {
    mocks.runJson.mockResolvedValue(rebuilt("/staged/disc (Track 1).bin"));
    const { apply } = setUp(
      "game.cue",
      CUE,
      ["disc.bin", "audio.bin"],
      ["/staged/disc (Track 1).bin", "/staged/disc (Track 2).bin"],
    );
    await apply();
    const sheet = mocks.files.get(mocks.runJson.mock.calls[0]?.[0].args.args.input);
    expect(sheet).toContain('FILE "/staged/disc (Track 1).bin" BINARY');
    expect(sheet).toContain('FILE "/staged/disc (Track 2).bin" BINARY');
  });

  it("returns the rebuilt track under the name of the one it replaces", async () => {
    mocks.runJson.mockResolvedValue(rebuilt("/staged/b.bin", 4704));
    const { apply, cleanups, workerIo } = setUp(
      "game.gdi",
      GDI,
      ["track01.bin", "track 03.bin"],
      ["/staged/a.bin", "/staged/b.bin"],
    );
    const result = await apply();
    expect(result).toMatchObject({ trackFileName: "track 03.bin", warnings: ["a file grew"] });
    expect(workerIo.createWorkerOutput.mock.calls[0]?.[0]).toMatchObject({
      fileName: "track 03.bin",
      filePath: "/out/rebuilt.bin",
      size: 4704,
    });
    // The output owns its folder from here on; only the staged inputs go.
    expect(mocks.removeManagedOpfsPath).not.toHaveBeenCalled();
    for (const cleanup of cleanups) expect(cleanup).toHaveBeenCalledOnce();
  });

  it.each(["/staged/unknown.bin", undefined])(
    "refuses a rebuilt track that is not one of the disc's: %s",
    async (path) => {
      mocks.runJson.mockResolvedValue(rebuilt(path));
      const { apply, cleanups, workerIo } = setUp("game.gdi", GDI, ["track01.bin"], ["/staged/a.bin"]);
      await expect(apply()).rejects.toThrow(`DCP apply rebuilt an unknown track: ${path ?? "(none reported)"}`);
      expect(workerIo.createWorkerOutput).not.toHaveBeenCalled();
      expect(mocks.removeManagedOpfsPath).toHaveBeenCalledOnce();
      for (const cleanup of cleanups) expect(cleanup).toHaveBeenCalledOnce();
    },
  );

  it("removes its files and passes on the reason when the engine fails", async () => {
    mocks.runJson.mockResolvedValue({
      events: [{ label: "the patch is for another disc", status: "failed" }],
      exitCode: 1,
      ok: false,
      stderr: "",
    });
    const { apply, cleanups } = setUp("game.gdi", GDI, ["track01.bin"], ["/staged/a.bin"]);
    await expect(apply()).rejects.toThrow("the patch is for another disc");
    expect(mocks.removeManagedOpfsPath).toHaveBeenCalledOnce();
    for (const cleanup of cleanups) expect(cleanup).toHaveBeenCalledOnce();
  });

  it("says that the DCP apply failed when the engine gives no reason", async () => {
    mocks.runJson.mockResolvedValue({ events: [], exitCode: 1, ok: false, stderr: "" });
    const { apply } = setUp("game.gdi", GDI, ["track01.bin"], ["/staged/a.bin"]);
    await expect(apply()).rejects.toThrow("DCP patch apply failed");
  });

  it("names the output it could not store when browser storage is full", async () => {
    mocks.runJson.mockResolvedValue({
      events: [{ error_code: "io.storage_full", label: "no space left", status: "failed" }],
      exitCode: 1,
      ok: false,
      stderr: "",
    });
    const { apply } = setUp("game.gdi", GDI, ["track01.bin"], ["/staged/a.bin"]);
    await expect(apply()).rejects.toMatchObject({
      details: { engineCode: "io.storage_full", operationLabel: "apply DCP patch output" },
      message: "no space left",
    });
  });

  it("says that no output came back when the worker has none to publish", async () => {
    mocks.runJson.mockResolvedValue(rebuilt("/staged/a.bin"));
    const { apply, workerIo } = setUp("game.gdi", GDI, ["track01.bin"], ["/staged/a.bin"]);
    workerIo.createWorkerOutput.mockImplementation((async (_output: unknown, _name: string, failureMessage: string) => {
      throw new Error(failureMessage);
    }) as never);
    await expect(apply()).rejects.toThrow("DCP patch worker did not return browser output");
    expect(mocks.removeManagedOpfsPath).toHaveBeenCalledOnce();
  });

  it("leaves a track that was not staged under its own name in the sheet", async () => {
    mocks.runJson.mockResolvedValue(rebuilt("/staged/a.bin"));
    // Two tracks on the disc, but only one staged.
    const { apply } = setUp("game.gdi", GDI, ["track01.bin", "track 03.bin"], ["/staged/a.bin"]);
    await apply();
    expect(mocks.files.get(mocks.runJson.mock.calls[0]?.[0].args.args.input)).toBe(
      '2\n1 0 4 2352 "/staged/a.bin" 0\n2 45000 4 2352 "track 03.bin" 0\n',
    );
  });

  it("numbers the staged tracks from 1", async () => {
    mocks.runJson.mockResolvedValue(rebuilt("/staged/b.bin"));
    const { apply, workerIo } = setUp(
      "game.gdi",
      GDI,
      ["track01.bin", "track 03.bin"],
      ["/staged/a.bin", "/staged/b.bin"],
    );
    await apply();
    const requests = (workerIo.stageSources.mock.calls as unknown as Array<[Array<Record<string, unknown>>]>)[0]?.[0];
    expect(requests?.slice(1, 3).map(({ pathPrefix }) => pathPrefix)).toEqual([
      "apply-dcp-track-1",
      "apply-dcp-track-2",
    ]);
  });

  it("logs the command, the sheet, and the staged tracks at trace level", async () => {
    mocks.runJson.mockResolvedValue(rebuilt("/staged/b.bin"));
    const { apply } = setUp("game.gdi", GDI, ["track01.bin", "track 03.bin"], ["/staged/a.bin", "/staged/b.bin"]);
    const onLog = vi.fn();
    await apply({ logLevel: "trace", onLog });
    expect(onLog).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          command: expect.objectContaining({ type: "patch" }),
          sheetPath: expect.stringMatching(/game\.gdi$/),
          tracks: ["/staged/a.bin", "/staged/b.bin"],
        }),
        level: "trace",
        message: "runJson patch-apply (dcp) dispatch",
      }),
    );
  });

  it("stages the sheet, every track, and the patch for the apply run", async () => {
    mocks.runJson.mockResolvedValue(rebuilt("/staged/b.bin"));
    const { apply, workerIo } = setUp(
      "game.gdi",
      GDI,
      ["track01.bin", "track 03.bin"],
      ["/staged/a.bin", "/staged/b.bin"],
    );
    const files = ["game.gdi", "track01.bin", "track 03.bin", "fix.dcp"].map((name) => new File([], name));
    const [sheet, first, second, patchFile] = files;
    const onLog = vi.fn();
    await apply({
      logLevel: "debug",
      onLog,
      patch: { patchFile },
      sheet: { fileName: "game.gdi", source: sheet },
      tracks: [
        { fileName: "track01.bin", source: first },
        { fileName: "track 03.bin", source: second },
      ],
    });

    const requests = (workerIo.stageSources.mock.calls as unknown as Array<[Array<Record<string, unknown>>]>)[0]?.[0];
    const common = { scope: "apply", trace: { logLevel: "debug", onLog } };
    expect(requests).toEqual([
      { ...common, fallbackFileName: "game.gdi", pathPrefix: expect.any(String), source: sheet },
      { ...common, fallbackFileName: "track01.bin", pathPrefix: expect.any(String), source: first },
      { ...common, fallbackFileName: "track 03.bin", pathPrefix: expect.any(String), source: second },
      {
        ...common,
        // A patch without a name of its own is staged as `patch.dcp`.
        fallbackFileName: "patch.dcp",
        pathBucket: "patches",
        pathPrefix: expect.any(String),
        source: patchFile,
      },
    ]);
    // Each input needs a prefix of its own, or two of them could be staged at one path.
    const prefixes = requests?.map((request) => request.pathPrefix);
    expect(prefixes?.every(Boolean)).toBe(true);
    expect(new Set(prefixes).size).toBe(4);
  });

  it("stages a named patch under its own name", async () => {
    mocks.runJson.mockResolvedValue(rebuilt("/staged/a.bin"));
    const { apply, workerIo } = setUp("game.gdi", GDI, ["track01.bin"], ["/staged/a.bin"]);
    await apply();
    const requests = (workerIo.stageSources.mock.calls as unknown as Array<[Array<Record<string, unknown>>]>)[0]?.[0];
    expect(requests?.at(-1)).toMatchObject({ fallbackFileName: "fix.dcp" });
  });

  it("asks for a raw track in its own folder and lists every staged input for the run", async () => {
    mocks.runJson.mockResolvedValue(rebuilt("/staged/b.bin"));
    const { apply } = setUp("game.gdi", GDI, ["track01.bin", "track 03.bin"], ["/staged/a.bin", "/staged/b.bin"]);
    const { signal } = new AbortController();
    await apply({ signal });
    const run = mocks.runJson.mock.calls[0] as unknown as [{ args: { args: Record<string, string> } }, unknown];
    const { args } = run[0].args;
    // Only `--no-compress` with a `.bin` output makes the engine write the track by itself.
    expect(args?.output).toMatch(/^\/work\/operations\/[0-9a-f-]+\/[^/]+\.bin$/);
    expect(args?.filter).toEqual(["rom", "patch"]);
    expect(run[1]).toMatchObject({
      invalidateMountCacheBeforeRun: true,
      knownInputPaths: [args?.input, "/staged/fix.dcp", "/staged/a.bin", "/staged/b.bin"],
      signal,
    });
  });

  it("treats only a name that ends in .gdi as a GDI sheet", async () => {
    mocks.runJson.mockResolvedValue(rebuilt("/staged/a.bin"));
    const { apply } = setUp("game.gdi.cue", 'FILE "track01.bin" BINARY\n', ["track01.bin"], ["/staged/a.bin"]);
    await apply();
    const sheetPath = mocks.runJson.mock.calls[0]?.[0].args.args.input;
    expect(sheetPath).toMatch(/\/game\.gdi\.cue$/);
    expect(mocks.files.get(sheetPath)).toContain('FILE "/staged/a.bin" BINARY');
  });

  it("names the copy of a nameless sheet as a CUE", async () => {
    mocks.runJson.mockResolvedValue(rebuilt("/staged/a.bin"));
    const { apply } = setUp("", 'FILE "track01.bin" BINARY\n', ["track01.bin"], ["/staged/a.bin"]);
    await apply();
    expect(mocks.runJson.mock.calls[0]?.[0].args.args.input).toMatch(/\/[^/]+\.cue$/);
  });

  it.each([
    ["nothing", 0],
    ["only the sheet", 1],
  ])("stops before the engine runs when the worker staged %s", async (_name, count) => {
    const { apply, cleanups, workerIo } = setUp("game.gdi", GDI, ["track01.bin"], ["/staged/a.bin"]);
    const staged = await workerIo.stageSources();
    workerIo.stageSources.mockResolvedValue(staged.slice(0, count));
    await expect(apply()).rejects.toThrow("DCP apply inputs were not staged");
    expect(mocks.runJson).not.toHaveBeenCalled();
    expect(mocks.removeManagedOpfsPath).toHaveBeenCalledOnce();
    expect(cleanups.map((cleanup) => cleanup.mock.calls.length)).toEqual(count ? [1, 0, 0] : [0, 0, 0]);
  });

  it.each([
    ["no details", undefined],
    ["no rebuilt track", { warnings: [] }],
    ["a path that is not text", { dcp_data_track: { path: 5 } }],
  ])("refuses a result with %s", async (_name, details) => {
    mocks.runJson.mockResolvedValue({
      events: [{ details, status: "succeeded" }],
      exitCode: 0,
      ok: true,
      stderr: "",
    });
    const { apply } = setUp("game.gdi", GDI, ["track01.bin"], ["/staged/a.bin"]);
    await expect(apply()).rejects.toThrow("DCP apply rebuilt an unknown track: (none reported)");
  });

  it.each([
    ["a failed run that exits with 0", false, 0],
    ["a run that exits with an error code", true, 1],
  ])("fails on %s", async (_name, ok, exitCode) => {
    mocks.runJson.mockResolvedValue({ ...rebuilt("/staged/a.bin"), exitCode, ok });
    const { apply, workerIo } = setUp("game.gdi", GDI, ["track01.bin"], ["/staged/a.bin"]);
    await expect(apply()).rejects.toThrow();
    expect(workerIo.createWorkerOutput).not.toHaveBeenCalled();
  });

  it("reads the track from the path it asked for when the engine lists no file", async () => {
    mocks.runJson.mockResolvedValue({
      ...rebuilt(undefined),
      events: [{ details: { dcp_data_track: { path: "/staged/a.bin" } }, status: "succeeded" }],
    });
    const { apply, workerIo } = setUp("game.gdi", GDI, ["track01.bin"], ["/staged/a.bin"]);
    await apply();
    expect(workerIo.createWorkerOutput.mock.calls[0]?.[0]).toMatchObject({
      filePath: mocks.runJson.mock.calls[0]?.[0].args.args.output,
      size: undefined,
    });
  });
});
