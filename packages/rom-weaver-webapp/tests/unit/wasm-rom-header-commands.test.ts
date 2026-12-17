import { beforeEach, describe, expect, it, vi } from "vitest";
import { invokeRomWeaverRomInfoWorker } from "../../src/lib/runtime/wasm-rom-header-commands.ts";

const { runJson } = vi.hoisted(() => ({ runJson: vi.fn() }));
vi.mock("../../src/storage/browser/browser-opfs-cleanup.ts", () => ({
  waitForBrowserOpfsBootCleanup: vi.fn(async () => undefined),
}));
vi.mock("../../src/workers/rom-weaver/rom-weaver-runner.ts", () => ({ runRomWeaverJson: runJson }));

const response = (details: unknown) => ({
  ok: true,
  exitCode: 0,
  stderr: "",
  events: [{ status: "succeeded", details }],
});

beforeEach(() => runJson.mockReset());

describe("invokeRomWeaverRomInfoWorker", () => {
  it("runs rom info on the staged ROM and returns its header fields", async () => {
    const romInfo = { header_offset: 0, system: "gba", system_name: "Game Boy Advance", title: "GAME" };
    runJson.mockResolvedValue(response({ rom_info: romInfo }));
    await expect(invokeRomWeaverRomInfoWorker({ inputPath: "/rom.gba" })).resolves.toEqual(romInfo);
    expect(runJson.mock.calls[0][0]).toEqual({
      type: "rom",
      args: { type: "info", args: { input: "/rom.gba", no_extract: true } },
    });
  });

  it("fails when the run carried no header fields", async () => {
    runJson.mockResolvedValue(response({ rom_info: { title: "no system" } }));
    await expect(invokeRomWeaverRomInfoWorker({ inputPath: "/rom.gba" })).rejects.toThrow(
      "Reading the ROM header returned no header fields",
    );
  });
});
