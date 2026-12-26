import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  invokeRomWeaverRomHeaderEditWorker,
  invokeRomWeaverRomInfoWorker,
} from "../../src/lib/runtime/wasm-rom-header-commands.ts";

const { runJson } = vi.hoisted(() => ({ runJson: vi.fn() }));
vi.mock("../../src/storage/browser/browser-opfs-cleanup.ts", () => ({
  waitForBrowserOpfsBootCleanup: vi.fn(async () => undefined),
}));
vi.mock("../../src/workers/rom-weaver/rom-weaver-runner.ts", () => ({ runRomWeaverJson: runJson }));
vi.mock("../../src/lib/runtime/run-output-paths.ts", () => ({
  runWithRomWeaverOutputScope: (_input: string, name: string, _known: string[], run: (outputPath: string) => unknown) =>
    run(`/out/${name}`),
}));

const response = (details: unknown) => ({
  ok: true,
  exitCode: 0,
  stderr: "",
  events: [{ status: "succeeded", details }],
});

beforeEach(() => runJson.mockReset());

describe("invokeRomWeaverRomInfoWorker", () => {
  it("probes the staged ROM and returns its header fields", async () => {
    const romInfo = { header_offset: 0, system: "gba", system_name: "Game Boy Advance", title: "GAME" };
    runJson.mockResolvedValue(response({ rom_info: romInfo }));
    await expect(invokeRomWeaverRomInfoWorker({ inputPath: "/rom.gba" })).resolves.toEqual(romInfo);
    expect(runJson.mock.calls[0][0]).toEqual({
      type: "probe",
      args: { input: "/rom.gba", rom_info: true },
    });
    expect(runJson.mock.calls[0][1].interactiveSelectionEnabled).toBe(false);
  });

  it("returns null when the run carried no header fields", async () => {
    runJson.mockResolvedValue(response({ rom_info: { title: "no system" } }));
    await expect(invokeRomWeaverRomInfoWorker({ inputPath: "/disc.chd" })).resolves.toBeNull();
  });

  it("returns null for a file with no header, and keeps other failures", async () => {
    const failure = (error_code: string | undefined) => ({
      ok: false,
      exitCode: 1,
      stderr: "",
      events: [{ command: "probe", error_code, label: "no registered handler matched", status: "failed" }],
    });
    runJson.mockResolvedValueOnce(failure("probe.no_rom_header"));
    await expect(invokeRomWeaverRomInfoWorker({ inputPath: "/notes.txt" })).resolves.toBeNull();
    runJson.mockResolvedValueOnce(failure(undefined));
    await expect(invokeRomWeaverRomInfoWorker({ inputPath: "/notes.txt" })).rejects.toThrow(
      "no registered handler matched",
    );
  });
});

describe("invokeRomWeaverRomHeaderEditWorker", () => {
  it.each([
    ["dir/game [!].sfc", ["dir/game [!].sfc"]],
    [undefined, undefined],
  ])("edits the ROM that probe read (%s) without prompting", async (extractedPath, select) => {
    runJson.mockResolvedValue(response({}));
    await invokeRomWeaverRomHeaderEditWorker({
      edit: { tool: "remove" },
      extractedPath,
      inputPath: "/roms.zip",
      outputName: "out.sfc",
    });
    const command = runJson.mock.calls[0][0];
    expect(command.args.args.select).toEqual(select);
    // The drawer takes archives, so extraction stays on.
    expect(command.args.args.no_extract).toBeUndefined();
    expect(runJson.mock.calls[0][1].interactiveSelectionEnabled).toBe(false);
  });
});
