import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBrowserDcpApply } from "../../src/platform/browser/workflow-runtime-dcp.ts";

const mocks = vi.hoisted(() => ({
  files: new Map<string, string>(),
  removeManagedOpfsPath: vi.fn(),
  runJson: vi.fn(),
}));
vi.mock("../../src/lib/runtime/wasm-command-shared.ts", () => ({
  relaySimpleProgress: () => undefined,
  runRomWeaverJson: mocks.runJson,
  throwRomWeaverFailureWithBrowserOutputContext: async (result: { events: Array<{ label: string }> }) => {
    throw new Error(result.events[0]?.label);
  },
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
  const apply = () =>
    createBrowserDcpApply(workerIo as never)({
      patch: { patchFile: new File([], "fix.dcp"), patchFileName: "fix.dcp" },
      sheet: source(sheetName),
      tracks: trackNames.map(source),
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
});
