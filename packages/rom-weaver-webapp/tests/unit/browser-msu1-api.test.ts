import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  openMsu1Files,
  planBrowserMsu1Pack,
  writeBrowserMsu1PackZip,
} from "../../src/platform/browser/browser-msu1-api.ts";

const mocks = vi.hoisted(() => ({
  extractAll: vi.fn(),
  mounted: new Map<string, File>(),
  removeManagedOpfsPath: vi.fn(),
  runJson: vi.fn(),
  vfs: { getFile: vi.fn(), remove: vi.fn(), stat: vi.fn() },
}));
vi.mock("../../src/lib/runtime/wasm-command-shared.ts", () => ({ runRomWeaverJson: mocks.runJson }));
vi.mock("../../src/lib/runtime/wasm-compression-commands.ts", () => ({
  invokeRomWeaverExtractAllWorker: mocks.extractAll,
}));
vi.mock("../../src/platform/browser/workflow-runtime-vfs-cleanup.ts", () => ({ browserVfs: mocks.vfs }));
vi.mock("../../src/storage/vfs/runtime-output.ts", () => ({
  createRuntimeOutputFromVfs: async (_vfs: unknown, path: string, fileName: string, options: object) => ({
    ...options,
    fileName,
    path,
  }),
}));
vi.mock("../../src/workers/protocol/browser-virtual-files.ts", () => ({
  registerBrowserVirtualFile: ({ path, source }: { path: string; source: File }) => {
    mocks.mounted.set(path, source);
    return () => mocks.mounted.delete(path);
  },
}));
vi.mock("../../src/workers/protocol/opfs-path.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/workers/protocol/opfs-path.ts")>()),
  removeManagedOpfsPath: mocks.removeManagedOpfsPath,
}));

const track = (name: string, bytes = "pcm") => new File([bytes], name);

const planned = (files: Array<{ name: string; source: string }>, plan: Record<string, unknown> = {}) => ({
  events: [
    {
      details: {
        msu1: {
          bad_tracks: [],
          files,
          has_data_file: true,
          missing_tracks: [],
          name: "Game",
          pack_name: "Game",
          skipped: [],
          ...plan,
        },
      },
      status: "succeeded",
    },
  ],
  exitCode: 0,
  ok: true,
  stderr: "",
});

const failed = (label: string) => ({ events: [{ label, status: "failed" }], exitCode: 1, ok: false, stderr: "" });

beforeEach(() => {
  mocks.extractAll.mockReset();
  mocks.runJson.mockReset();
  mocks.removeManagedOpfsPath.mockReset().mockResolvedValue(undefined);
  mocks.vfs.getFile.mockReset();
});

afterEach(() => {
  // A mount that outlives its run would keep the picked file's bytes alive.
  expect([...mocks.mounted.keys()]).toEqual([]);
});

describe("MSU-1 packs in the browser", () => {
  it("keeps two picked files with one name apart, in the plan's order", async () => {
    const first = track("song-1.pcm", "first");
    const second = track("song-1.pcm", "second");
    mocks.runJson.mockImplementation(async ({ command, dry_run: dryRun }) => {
      expect(dryRun).toBe(true);
      const [firstPath, secondPath] = command.args.args.input;
      expect(firstPath).not.toBe(secondPath);
      return planned([
        { name: "Game-2.pcm", source: secondPath },
        { name: "Game-1.pcm", source: firstPath },
      ]);
    });
    const { plan, sources } = await planBrowserMsu1Pack({ files: [first, second], name: "Game" });
    expect(plan.files.map((file) => file.name)).toEqual(["Game-2.pcm", "Game-1.pcm"]);
    expect(sources[0]).toBe(second);
    expect(sources[1]).toBe(first);
  });

  it("refuses a plan that names a file nobody picked", async () => {
    mocks.runJson.mockResolvedValue(planned([{ name: "Game-1.pcm", source: "/work/other.pcm" }]));
    await expect(planBrowserMsu1Pack({ files: [track("song-1.pcm")], name: "Game" })).rejects.toThrow(
      "named a file that was not picked: /work/other.pcm",
    );
  });

  it.each([
    { bad_tracks: ["1"] },
    { missing_tracks: undefined },
    { skipped: undefined },
    { has_data_file: "yes" },
    { name: undefined },
    { files: [{ name: "Game-1.pcm" }] },
  ])("refuses a malformed plan: %j", async (plan) => {
    mocks.runJson.mockResolvedValue(planned([], plan));
    await expect(planBrowserMsu1Pack({ files: [track("song-1.pcm")], name: "Game" })).rejects.toThrow(
      "The MSU-1 pack plan is missing or malformed.",
    );
  });

  it("names the picked file, not its private copy, when the engine fails", async () => {
    mocks.runJson.mockImplementation(async ({ command }) => failed(`${command.args.args.input[0]} has no MSU1 header`));
    const error = await planBrowserMsu1Pack({ files: [track("song-1.pcm")], name: "Game" }).catch((reason) => reason);
    expect(error.message).toContain("song-1.pcm has no MSU1 header");
    expect(error.message).not.toContain("/work/");
  });

  it("takes only the pack files out of an archive and keeps them until disposed", async () => {
    mocks.extractAll.mockImplementation(async ({ inputPath, outDirPath }) => {
      expect(inputPath).toMatch(/\/Pack\.zip$/);
      return ["Game.msu", "readme.txt", "music/Game-1.PCM"].map((name) => ({ filePath: `${outDirPath}/${name}` }));
    });
    mocks.vfs.getFile.mockImplementation(async (path: string) => new File([path], "stored"));
    const opened = await openMsu1Files({ files: [track("Pack.msu1"), track("extra-2.pcm")] });
    expect(opened.sources.map((file) => file.name)).toEqual(["Game.msu", "Game-1.PCM", "extra-2.pcm"]);
    expect(mocks.removeManagedOpfsPath).not.toHaveBeenCalled();
    await opened.dispose();
    expect(mocks.removeManagedOpfsPath).toHaveBeenCalledOnce();
  });

  it.each([
    { entries: ["readme.txt"], reason: "The pack contains no .msu or .pcm files." },
    { entries: ["Game.msu"], reason: "Missing MSU-1 archive member" },
  ])("removes what it extracted when the archive is no use: $reason", async ({ entries, reason }) => {
    mocks.extractAll.mockImplementation(async ({ outDirPath }) =>
      entries.map((name) => ({ filePath: `${outDirPath}/${name}` })),
    );
    mocks.vfs.getFile.mockResolvedValue(undefined);
    await expect(openMsu1Files({ files: [track("Pack.zip")] })).rejects.toThrow(reason);
    expect(mocks.removeManagedOpfsPath).toHaveBeenCalledOnce();
  });

  it("removes what it extracted when the plan fails", async () => {
    mocks.extractAll.mockImplementation(async ({ outDirPath }) => [{ filePath: `${outDirPath}/Game.msu` }]);
    mocks.vfs.getFile.mockResolvedValue(track("Game.msu"));
    mocks.runJson.mockResolvedValue(failed("bad track"));
    await expect(planBrowserMsu1Pack({ files: [track("Pack.zip")], name: "Game" })).rejects.toThrow("bad track");
    expect(mocks.removeManagedOpfsPath).toHaveBeenCalledOnce();
  });

  describe("writing the ZIP", () => {
    const pack = () => ({
      dispose: async () => undefined,
      plan: {
        bad_tracks: [],
        files: [
          { name: "Game-1.pcm", source: "b.pcm" },
          { name: "Game.msu", source: "a.msu" },
        ],
        has_data_file: true,
        missing_tracks: [],
        name: "Game",
        pack_name: "Game",
      } as never,
      sources: [track("b.pcm", "music"), track("a.msu", "data")],
    });

    it("gives every file its planned name and does not recompress the music", async () => {
      let contents: Array<[string, string]> = [];
      mocks.runJson.mockImplementation(async ({ args }) => {
        const bytes = await Promise.all(args.input.map((path: string) => mocks.mounted.get(path)?.text()));
        contents = args.entry_names.map((name: string, index: number) => [name, bytes[index]]);
        expect(args).toMatchObject({ codec: ["store"], format: "zip" });
        return planned([]);
      });
      const output = await writeBrowserMsu1PackZip({ plan: pack() });
      expect(contents).toEqual([
        ["Game-1.pcm", "music"],
        ["Game.msu", "data"],
      ]);
      expect(output.fileName).toBe("Game (MSU-1).zip");
      expect(mocks.removeManagedOpfsPath).not.toHaveBeenCalled();
    });

    it("removes a partial ZIP and passes on the reason", async () => {
      mocks.runJson.mockResolvedValue(failed("the ZIP could not be finished"));
      await expect(writeBrowserMsu1PackZip({ plan: pack() })).rejects.toThrow("the ZIP could not be finished");
      expect(mocks.removeManagedOpfsPath).toHaveBeenCalledOnce();
    });
  });
});
