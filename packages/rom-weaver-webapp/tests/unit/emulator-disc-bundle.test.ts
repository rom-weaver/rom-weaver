import { beforeEach, describe, expect, it, vi } from "vitest";
import { prepareDiscEmulatorBundle } from "../../src/platform/browser/emulator-disc-bundle.ts";

const state = vi.hoisted(() => ({
  cleanup: vi.fn(),
  readBlob: vi.fn(),
  stat: vi.fn(),
  write: vi.fn(),
  writeText: vi.fn(),
}));
vi.mock("../../src/lib/runtime/run-output-paths.ts", () => ({
  createRomWeaverOutputScope: () => ({ rootPath: "/work/operations/disc-1", cleanup: state.cleanup }),
}));
vi.mock("../../src/lib/runtime/wasm-playlist-commands.ts", () => ({ invokeRomWeaverPlaylistWrite: state.write }));
vi.mock("../../src/storage/vfs/runtime-output.ts", () => ({ readRuntimeOutputFile: state.readBlob }));
vi.mock("../../src/platform/browser/workflow-runtime-vfs-cleanup.ts", () => ({
  browserVfs: { stat: state.stat },
  writeTextToBrowserVfs: state.writeText,
}));

const name = "a".repeat(40);
const bundle = (signal?: AbortSignal) =>
  prepareDiscEmulatorBundle(
    { fileName: "Game.cue", text: "cue text", trackPaths: { "Game (Track 1).bin": "/work/x/Game (Track 1).bin" } },
    name,
    { signal },
  );

beforeEach(() => {
  vi.resetAllMocks();
  state.cleanup.mockResolvedValue(undefined);
  state.write.mockResolvedValue(undefined);
  state.stat.mockResolvedValue({ size: 3 });
  state.readBlob.mockResolvedValue(new Blob(["zip"]));
});

describe("disc emulator bundle", () => {
  it("writes a stored ZIP named after the save, and keeps it until release", async () => {
    const result = await bundle();
    expect(state.write).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        codec: "store",
        inputs: ["/work/operations/disc-1/Game.cue"],
        knownPaths: ["/work/operations/disc-1/Game.cue", "/work/x/Game (Track 1).bin"],
        stagedPaths: { "/work/operations/disc-1/Game (Track 1).bin": "/work/x/Game (Track 1).bin" },
        name,
        output: `/work/operations/disc-1/${name}.zip`,
        rename: true,
      }),
    );
    expect(state.writeText).toHaveBeenCalledWith("/work/operations/disc-1/Game.cue", "cue text");
    expect(state.cleanup).not.toHaveBeenCalled();
    await result.release();
    expect(state.cleanup).toHaveBeenCalledOnce();
  });

  it("cleans up a ZIP that is missing or empty", async () => {
    state.stat.mockResolvedValue(null);
    await expect(bundle()).rejects.toThrow("missing or empty");
    expect(state.cleanup).toHaveBeenCalledOnce();
  });

  it("reports full storage", async () => {
    state.write.mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    await expect(bundle()).rejects.toMatchObject({ code: "STORAGE_FULL" });
    expect(state.cleanup).toHaveBeenCalledOnce();
  });

  it("reports running out of memory", async () => {
    state.write.mockRejectedValue(new RangeError("Array buffer allocation failed"));
    await expect(bundle()).rejects.toMatchObject({ code: "OUT_OF_MEMORY" });
  });

  it("writes nothing once cancelled", async () => {
    await expect(bundle(AbortSignal.abort())).rejects.toThrow();
    expect(state.write).not.toHaveBeenCalled();
    expect(state.cleanup).toHaveBeenCalledOnce();
  });
});
