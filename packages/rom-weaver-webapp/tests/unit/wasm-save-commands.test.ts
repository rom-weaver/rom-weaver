import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  invokeRomWeaverSaveCreateWorker,
  invokeRomWeaverSaveIdentifyWorker,
  invokeRomWeaverSaveInspectWorker,
  invokeRomWeaverSaveSetWorker,
} from "../../src/lib/runtime/wasm-save-commands.ts";

const { removeManagedOpfsPath, runJson } = vi.hoisted(() => ({ removeManagedOpfsPath: vi.fn(), runJson: vi.fn() }));
vi.mock("../../src/lib/runtime/wasm-command-shared.ts", () => ({ runRomWeaverJson: runJson }));
vi.mock("../../src/workers/protocol/opfs-path.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/workers/protocol/opfs-path.ts")>()),
  removeManagedOpfsPath,
}));

const PREVIEW = { changed: true, changes: [] };

const succeeded = (saveEditor: unknown, details: Record<string, unknown> = {}) => ({
  events: [{ details: { ...details, save_editor: saveEditor }, elapsed_ms: 12, status: "succeeded" }],
  exitCode: 0,
  ok: true,
  stderr: "",
});

const ended = (status: "failed" | "unsupported", label: string) => ({
  events: [{ details: { save_editor: { recognition: { candidates: [] } } }, label, status }],
  exitCode: 1,
  ok: false,
  stderr: "",
});

const edit = { assignments: ["trainer.money=5"], inputPath: "/work/input/red.sav", outputName: "red.sav" };
/** The `save` subcommand the engine was asked to run. */
const command = () => runJson.mock.calls[0]?.[0].args;

beforeEach(() => {
  runJson.mockReset();
  removeManagedOpfsPath.mockReset().mockResolvedValue(undefined);
});

describe("save commands", () => {
  it("previews an edit without asking the engine to write", async () => {
    runJson.mockResolvedValue(succeeded({ preview: PREVIEW }));
    const preview = await invokeRomWeaverSaveSetWorker({ ...edit, dryRun: true });
    expect(command()).toMatchObject({
      args: { assignments: ["trainer.money=5"], dry_run: true, input: "/work/input/red.sav" },
      type: "set",
    });
    expect(command().args).not.toHaveProperty("output");
    expect(command().args).not.toHaveProperty("force");
    expect(preview).toEqual({ preview: PREVIEW });
  });

  it("writes an edit to its own folder, never over the save it read", async () => {
    runJson.mockResolvedValue(succeeded({ preview: PREVIEW }));
    const written = await invokeRomWeaverSaveSetWorker({ ...edit, outputName: "../input/red.sav" });
    const { dry_run: dryRun, input, output } = command().args;
    expect(dryRun).toBe(false);
    expect(input).toBe("/work/input/red.sav");
    expect(output).toMatch(/^\/work\/operations\/[0-9a-f-]+\/red\.sav$/);
    expect(written).toMatchObject({ fileName: "red.sav", filePath: output, preview: PREVIEW });
    expect(removeManagedOpfsPath).not.toHaveBeenCalled();
  });

  it("returns the file the engine says it wrote and keeps it until cleanup", async () => {
    runJson.mockImplementation(async ({ args }) =>
      succeeded(
        { preview: PREVIEW },
        { emitted_files: [{ file_name: "red.sav", path: args.args.output, size_bytes: 32_768 }] },
      ),
    );
    const written = await invokeRomWeaverSaveSetWorker(edit);
    if (!("cleanup" in written)) throw new Error("a real edit returns its file");
    expect(written).toMatchObject({ filePath: command().args.output, size: 32_768 });
    expect(removeManagedOpfsPath).not.toHaveBeenCalled();
    await written.cleanup();
    expect(removeManagedOpfsPath.mock.calls[0]?.[0]).toBe(command().args.output.replace(/\/red\.sav$/, ""));
  });

  it("removes the output folder and reports the engine's reason when an edit fails", async () => {
    runJson.mockResolvedValue(ended("failed", "save_value_range: the value is too large"));
    await expect(invokeRomWeaverSaveSetWorker(edit)).rejects.toThrow("the value is too large");
    expect(removeManagedOpfsPath).toHaveBeenCalledOnce();
  });

  it("passes the save a new one starts from as its template", async () => {
    runJson.mockResolvedValue(succeeded({ preview: PREVIEW }));
    await invokeRomWeaverSaveCreateWorker({ ...edit, game: "pokemon-red", romSha1: "a".repeat(40) });
    expect(command()).toMatchObject({
      args: { game: "pokemon-red", rom_sha1: "a".repeat(40), template: "/work/input/red.sav" },
      type: "create",
    });
    expect(command().args).not.toHaveProperty("input");
  });

  it("returns an unknown save from identify and throws for the same answer elsewhere", async () => {
    runJson.mockResolvedValue(ended("unsupported", "no editor for this save"));
    const input = { inputPath: "/work/input/red.sav" };
    expect((await invokeRomWeaverSaveIdentifyWorker(input)).parsed.recognition).toEqual({ candidates: [] });
    await expect(invokeRomWeaverSaveInspectWorker(input)).rejects.toThrow("no editor for this save");
  });

  it("throws when identify itself fails", async () => {
    runJson.mockResolvedValue(ended("failed", "could not read the save"));
    await expect(invokeRomWeaverSaveIdentifyWorker({ inputPath: "/work/input/red.sav" })).rejects.toThrow(
      "could not read the save",
    );
  });
});
