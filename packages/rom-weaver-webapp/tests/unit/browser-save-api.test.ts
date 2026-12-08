import { beforeEach, describe, expect, it, vi } from "vitest";

const stageSource = vi.fn();
const createWorkerOutput = vi.fn();
const invokeRomWeaverSaveCreateWorker = vi.fn();
const invokeRomWeaverSaveIdentifyWorker = vi.fn();
const invokeRomWeaverSaveListGamesWorker = vi.fn();

vi.mock("../../src/platform/browser/workflow-runtime.ts", () => ({
  browserRuntime: { workerIo: { createWorkerOutput, stageSource } },
}));
vi.mock("../../src/storage/vfs/runtime-output.ts", () => ({
  readRuntimeOutputBlob: vi.fn().mockResolvedValue(new Blob(["save"])),
}));
vi.mock("../../src/lib/runtime/wasm-command-runtime.ts", () => ({
  invokeRomWeaverSaveCreateWorker,
  invokeRomWeaverSaveIdentifyWorker,
  invokeRomWeaverSaveInspectWorker: vi.fn(),
  invokeRomWeaverSaveListGamesWorker,
  invokeRomWeaverSaveSetWorker: vi.fn(),
}));

const { createSave, identifySave, listSaveGames } = await import("../../src/platform/browser/browser-save-api.ts");

beforeEach(() => vi.clearAllMocks());

describe("browser save API", () => {
  it("forwards the staged save path and cleans the input after success", async () => {
    const cleanupSave = vi.fn().mockResolvedValue(undefined);
    stageSource.mockResolvedValueOnce({ cleanup: cleanupSave, filePath: "/work/save.sav" });
    invokeRomWeaverSaveIdentifyWorker.mockResolvedValue({ parsed: { saveSize: 64 } });

    await expect(identifySave({ source: new File(["save"], "save.sav") })).resolves.toEqual({
      saveSize: 64,
    });
    expect(invokeRomWeaverSaveIdentifyWorker).toHaveBeenCalledWith(
      expect.objectContaining({ inputPath: "/work/save.sav" }),
    );
    expect(invokeRomWeaverSaveIdentifyWorker.mock.calls[0][0]).not.toHaveProperty("schemaPath");
    expect(cleanupSave).toHaveBeenCalledOnce();
  });

  it.each([
    ["super-mario-world-schema", "super-mario-world.sav"],
    ["pokemon-ruby", "pokemon-ruby.sav"],
  ])("names the generated save for %s without the catalog suffix", async (game, fileName) => {
    invokeRomWeaverSaveCreateWorker.mockResolvedValue({ filePath: "/work/out.sav" });
    createWorkerOutput.mockResolvedValue({ dispose: vi.fn() });
    const file = await createSave({ game });
    expect(file.name).toBe(fileName);
  });

  it("lists compiled catalog games without staging a source", async () => {
    invokeRomWeaverSaveListGamesWorker.mockResolvedValue({ parsed: { games: [], generationGames: [] } });
    await expect(listSaveGames()).resolves.toEqual({ games: [], generationGames: [] });
    expect(invokeRomWeaverSaveListGamesWorker).toHaveBeenCalledWith({ signal: undefined });
    expect(stageSource).not.toHaveBeenCalled();
  });
});
