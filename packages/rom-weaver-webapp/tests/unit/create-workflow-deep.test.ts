import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  archiveOutput: vi.fn(),
  createPatchFileFromPublicOutput: vi.fn(),
  prepareInputAssets: vi.fn(),
  toPublicOutput: vi.fn((file: { fileName?: string; fileSize?: number }) => ({
    fileName: file.fileName || "patch.bps",
    size: file.fileSize ?? 0,
  })),
  hasArchiveFileName: vi.fn((name: string, compression: string) =>
    compression === "zip" ? name.endsWith(".zip") : name.endsWith(".7z"),
  ),
}));

vi.mock("../../src/lib/input/input-preparation-service.ts", () => ({
  prepareInputAssets: mocks.prepareInputAssets,
}));
vi.mock("../../src/lib/output/archive-output-service.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/output/archive-output-service.ts")>();
  return {
    ...actual,
    createSingleFileArchiveOutput: mocks.archiveOutput,
    hasArchiveFileName: mocks.hasArchiveFileName,
  };
});
vi.mock("../../src/lib/runtime/public-output-bin-file.ts", () => ({
  createPatchFileFromPublicOutput: mocks.createPatchFileFromPublicOutput,
}));
vi.mock("../../src/lib/apply/patch-apply-service.ts", () => ({ toPublicOutput: mocks.toPublicOutput }));

import { runCreateWorkflow } from "../../src/lib/create/workflow.ts";

const original = { fileName: "original.bin", fileSize: 100, getExtension: () => "bin" };
const modified = { fileName: "modified.bin", fileSize: 120, getExtension: () => "bin" };

const runtime = {
  name: "browser",
  patch: {
    createPatch: vi.fn(async (input) => {
      input.onProgress?.({ current: 2, total: 4, label: "creating", percent: 50 });
      return {
        format: input.format,
        output: { fileName: input.outputName, path: "/work/patch", size: 15 },
        sizeSummary: { outputSize: 15, inputSize: 120 },
      };
    }),
  },
};

beforeEach(() => {
  mocks.archiveOutput.mockReset();
  mocks.createPatchFileFromPublicOutput.mockReset();
  mocks.prepareInputAssets.mockReset();
  mocks.toPublicOutput.mockClear();
  mocks.hasArchiveFileName.mockClear();
  runtime.patch.createPatch.mockClear();
});

describe("runCreateWorkflow validation", () => {
  it("requires an output name before checking runtime capabilities", async () => {
    await expect(runCreateWorkflow({ original, modified, options: {} }, runtime as never)).rejects.toThrow(
      "output.outputName is required",
    );
    expect(runtime.patch.createPatch).not.toHaveBeenCalled();
  });

  it("requires the wasm patch capability", async () => {
    await expect(
      runCreateWorkflow({ original, modified, options: { output: { outputName: "patch.bps" } } }, {
        name: "browser",
        patch: {},
      } as never),
    ).rejects.toThrow("Patch creation requires the rom-weaver wasm runtime");
  });
});

describe("runCreateWorkflow worker path", () => {
  it("creates an uncompressed patch from direct sources with metadata and progress", async () => {
    const onProgress = vi.fn();
    const onLog = vi.fn();
    const result = await runCreateWorkflow(
      {
        original,
        modified,
        originalCrc32: " A1B2C3D4 ",
        options: {
          format: "ips",
          output: { outputName: "custom.ips" },
          patch: { metadata: { title: "demo", version: 2 } },
          workers: { threads: 3 },
          logging: { level: "debug" },
          onLog,
          onProgress,
        },
      },
      runtime as never,
    );

    expect(runtime.patch.createPatch).toHaveBeenCalledWith(
      expect.objectContaining({
        checksumName: true,
        format: "ips",
        logLevel: "debug",
        metadata: { title: "demo", version: 2 },
        modified,
        original,
        outputName: "custom.ips",
        sourceCrc32: "a1b2c3d4",
        threads: 3,
        onLog,
      }),
    );
    expect(onProgress).toHaveBeenCalledWith(
      expect.objectContaining({ label: "creating", percent: 50, stage: "create" }),
    );
    expect(result).toEqual({
      format: "ips",
      output: { fileName: "custom.ips", path: "/work/patch", size: 15 },
      sizeSummary: { outputSize: 15, inputSize: 120 },
    });
  });

  it("prepares archive sources and preserves the role on candidate events", async () => {
    const candidates: unknown[] = [];
    mocks.prepareInputAssets.mockImplementation(async (source, options) => {
      options.onCandidatesFound?.({ candidates: [{ fileName: source.fileName }], sourceName: source.fileName });
      return [{ file: { fileName: `${source.fileName}.iso`, fileSize: 80 }, kind: "rom", patchable: true }];
    });
    const onCandidatesFound = vi.fn((event) => candidates.push(event));

    await runCreateWorkflow(
      {
        original: { fileName: "original.zip", source: "/work/original.zip" } as never,
        modified: { fileName: "modified.zip", source: "/work/modified.zip" } as never,
        selectedOriginalEntryName: "original.iso",
        selectedModifiedEntryName: "modified.iso",
        options: { output: { outputName: "patch.bps" }, onCandidatesFound },
      },
      runtime as never,
    );

    expect(mocks.prepareInputAssets).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ fileName: "original.zip" }),
      expect.objectContaining({ onCandidatesFound: expect.any(Function) }),
      0,
      runtime,
      "original.iso",
    );
    expect(mocks.prepareInputAssets).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ fileName: "modified.zip" }),
      expect.objectContaining({ onCandidatesFound: expect.any(Function) }),
      0,
      runtime,
      "modified.iso",
    );
    expect(candidates).toEqual([
      expect.objectContaining({ role: "original", candidates: [{ fileName: "original.zip" }] }),
      expect.objectContaining({ role: "modified", candidates: [{ fileName: "modified.zip" }] }),
    ]);
  });

  it("compresses a requested archive output and reports compression timing", async () => {
    mocks.createPatchFileFromPublicOutput.mockResolvedValue({ fileName: "modified.bps", fileSize: 15 });
    mocks.archiveOutput.mockImplementation(async ({ options: _options, ...input }) => {
      input.trace(
        async () => ({ fileName: "patch.zip", size: 9, timing: { elapsedMs: 4.6 } }),
        () => ({}),
      );
      return { fileName: "patch.zip", size: 9, timing: { elapsedMs: 4.6 } };
    });
    const result = await runCreateWorkflow(
      {
        original,
        modified,
        options: { format: "bps", output: { outputName: "patch.zip", compression: "zip" } },
      },
      runtime as never,
    );

    expect(mocks.createPatchFileFromPublicOutput).toHaveBeenCalledWith(
      expect.objectContaining({ fileName: "modified.bps" }),
      "modified.bps",
      { materializeBlob: false, preferExternalFilePath: true },
    );
    expect(mocks.archiveOutput).toHaveBeenCalledWith(
      expect.objectContaining({
        compression: "zip",
        entryNameDetailKey: "patchEntryName",
        fallbackEntryName: "modified.bps",
      }),
    );
    expect(result).toMatchObject({
      format: "bps",
      output: { fileName: "patch.zip", size: 9 },
      sizeSummary: { outputSize: 9, rawSize: 15, compressionTimeMs: 5 },
    });
  });

  it("names an unnamed archive entry after the patch format and leaves unknown timing out", async () => {
    mocks.createPatchFileFromPublicOutput.mockResolvedValue({ fileName: "", fileSize: 15 });
    mocks.archiveOutput.mockResolvedValue({ fileName: "patch.zip", size: 9 });
    runtime.patch.createPatch.mockResolvedValueOnce({
      output: { fileName: "patch.ips", size: 15 },
      sizeSummary: { inputSize: 120, outputSize: 15 },
      warnings: ["inputs are identical"],
    } as never);
    const result = await runCreateWorkflow(
      { modified, options: { format: "ips", output: { compression: "zip", outputName: "patch.zip" } }, original },
      runtime as never,
    );
    expect(mocks.archiveOutput).toHaveBeenCalledWith(
      expect.objectContaining({
        fallbackEntryName: "patch.ips",
        unsupportedRuntimeMessage: "Patch output compression requires the rom-weaver wasm runtime",
      }),
    );
    expect(result).toStrictEqual({
      format: "ips",
      output: { fileName: "patch.zip", size: 9 },
      sizeSummary: { inputSize: 120, outputSize: 9, rawSize: 15 },
      warnings: ["inputs are identical"],
    });
  });

  it("keeps an archive-like name for a patch that is not compressed", async () => {
    await runCreateWorkflow({ modified, options: { output: { outputName: "patch.7z" } }, original }, runtime as never);
    expect(runtime.patch.createPatch).toHaveBeenCalledWith(
      expect.objectContaining({ format: "bps", outputName: "patch.7z" }),
    );
  });

  it("names a compressed patch after its source, or by role when the source has no name", async () => {
    mocks.createPatchFileFromPublicOutput.mockResolvedValue({ fileName: "patch.bps", fileSize: 15 });
    mocks.archiveOutput.mockResolvedValue({ fileName: "patch.zip", size: 9 });
    const options = { output: { compression: "zip", outputName: "patch.zip" } };
    const unnamed = { original: new Uint8Array(4) as never, modified: new Uint8Array(4) as never, options };
    await runCreateWorkflow(unnamed as never, runtime as never);
    await runCreateWorkflow({ ...unnamed, codes: ["00A1B2:01"] } as never, runtime as never);
    expect(runtime.patch.createPatch.mock.calls.map(([call]) => call.outputName)).toEqual([
      "modified.bps",
      "original.bps",
    ]);
  });

  it("bakes trimmed cheat codes in place of a modified ROM", async () => {
    await runCreateWorkflow(
      {
        codeKind: "game-genie",
        codes: [" 00A1B2:01 ", " ", null],
        modified,
        options: { output: { outputName: "patch.bps" } },
        original,
      } as never,
      runtime as never,
    );
    const [call] = runtime.patch.createPatch.mock.calls[0] ?? [];
    expect(call).toMatchObject({ codeKind: "game-genie", codes: ["00A1B2:01"] });
    expect(call).not.toHaveProperty("modified");
    await runCreateWorkflow(
      { codes: [" ", null], modified, options: { output: { outputName: "patch.bps" } }, original } as never,
      runtime as never,
    );
    expect(runtime.patch.createPatch.mock.calls[1]?.[0]).toMatchObject({ modified });
  });

  it("says that it is creating the patch until the engine says more", async () => {
    runtime.patch.createPatch.mockImplementationOnce(async (input) => {
      for (const label of ["", 5]) input.onProgress?.({ label, percent: 50 });
      return { format: "bps", output: {}, sizeSummary: {} } as never;
    });
    const onProgress = vi.fn();
    await runCreateWorkflow(
      { modified, options: { onProgress, output: { outputName: "patch.bps" } }, original },
      runtime as never,
    );
    const creating = { label: "Creating patch...", stage: "create" };
    expect(onProgress.mock.calls.map(([event]) => event)).toEqual([
      expect.objectContaining({ ...creating, percent: null }),
      expect.objectContaining({ ...creating, percent: 50 }),
      expect.objectContaining({ ...creating, percent: 50 }),
    ]);
  });

  it("fails when a source holds nothing to patch", async () => {
    mocks.prepareInputAssets.mockResolvedValue([]);
    await expect(
      runCreateWorkflow(
        { modified, options: { output: { outputName: "a.bps" } }, original, selectedOriginalEntryName: "a.iso" },
        runtime as never,
      ),
    ).rejects.toThrow("original source did not contain a patchable file");
  });

  it("traces each stage with what it works on", async () => {
    mocks.prepareInputAssets.mockResolvedValue([{ file: modified, kind: "rom", patchable: true }]);
    mocks.createPatchFileFromPublicOutput.mockResolvedValue({ fileName: "patch.bps", fileSize: 15 });
    mocks.archiveOutput.mockImplementation(async ({ trace }) =>
      trace(
        async () => ({ fileName: "patch.zip", size: 9 }),
        () => ({ entryCount: 1 }),
      ),
    );
    const onLog = vi.fn();
    const result = await runCreateWorkflow(
      {
        modified: new Uint8Array(4) as never,
        options: {
          logging: { level: "trace" },
          onLog,
          output: { compression: "zip", outputName: "patch.zip" },
        },
        original: new Uint8Array(4) as never,
        selectedModifiedEntryName: "modified.iso",
      },
      runtime as never,
    );
    expect(result.output).toEqual({ fileName: "patch.zip", size: 9 });
    const stages = onLog.mock.calls.map(([{ details, message, namespace }]) => ({
      message,
      namespace,
      role: details.role,
      stage: details.stage,
    }));
    const stage = (message: string, name: string, role: string) => ({
      message,
      namespace: "workflow:create",
      role,
      stage: name,
    });
    expect(stages).toEqual([
      stage("stage.skip", "source.prepare", "original"),
      stage("stage.start", "source.prepare", "modified"),
      stage("stage.finish", "source.prepare", "modified"),
      stage("stage.start", "create", "output"),
      stage("stage.finish", "create", "output"),
      stage("stage.start", "compress", "output"),
      stage("stage.finish", "compress", "output"),
    ]);
    const details = onLog.mock.calls.map(([record]) => record.details);
    expect(details[0]).toMatchObject({ reason: "direct source", sourceName: "original.bin" });
    expect(details[1]).toMatchObject({ selectedArchiveEntry: "modified.iso", sourceName: "modified.bin" });
    expect(details[3]).toMatchObject({ codeCount: 0, patchType: "bps", worker: true });
    expect(details[5]).toMatchObject({ entryCount: 1 });
  });

  it("rejects invalid output compression after the worker result", async () => {
    await expect(
      runCreateWorkflow(
        { original, modified, options: { output: { outputName: "patch.bps", compression: "chd" } } },
        runtime as never,
      ),
    ).rejects.toThrow("Unsupported create patch output compression: chd");
    expect(runtime.patch.createPatch).not.toHaveBeenCalled();
  });

  it.each(["not-a-crc", "a1b2c3d4e", "0xa1b2c3d4"])("does not name the patch after the crc32 %s", async (crc32) => {
    await runCreateWorkflow(
      { original, modified, originalCrc32: crc32, options: { output: { outputName: "patch.bps" } } },
      runtime as never,
    );
    expect(runtime.patch.createPatch).toHaveBeenCalledWith(
      expect.objectContaining({ checksumName: false, sourceCrc32: undefined }),
    );
  });

  it("deletes the uncompressed patch when its compression fails or is cancelled", async () => {
    const dispose = vi.fn(async () => undefined);
    runtime.patch.createPatch.mockResolvedValueOnce({
      format: "bps",
      output: { dispose, fileName: "patch.bps", path: "/work/patch", size: 15 },
      sizeSummary: { inputSize: 120, outputSize: 15 },
    } as never);
    mocks.createPatchFileFromPublicOutput.mockResolvedValue({ fileName: "patch.bps", fileSize: 15 });
    mocks.archiveOutput.mockRejectedValue(new Error("cancelled"));
    await expect(
      runCreateWorkflow(
        { modified, options: { format: "bps", output: { compression: "zip", outputName: "patch.zip" } }, original },
        runtime as never,
      ),
    ).rejects.toThrow("cancelled");
    expect(dispose).toHaveBeenCalledOnce();
  });
});
