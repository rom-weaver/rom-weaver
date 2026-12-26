import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ resolvePatchTargets: vi.fn() }));
vi.mock("../../src/lib/apply/patch-apply-service.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/apply/patch-apply-service.ts")>()),
  resolvePatchTargets: mocks.resolvePatchTargets,
}));

import { runApplyWorkflow } from "../../src/lib/apply/workflow.ts";
import { createLazyExternalPatchFile } from "../../src/lib/input/binary-service.ts";

const vfs = { normalizePath: (path: string) => path };

const createOutput = (fileName: string, size: number) => {
  const dispose = vi.fn(async () => undefined);
  return { cleanup: dispose, dispose, fileName, path: `/out/${fileName}`, size, vfs };
};

/** One patch for each ROM. The ROMs' and patches' own files must outlive a failed run, so it can be repeated. */
const arrange = (romNames: string[]) => {
  const releaseSource = vi.fn(async () => undefined);
  const createSourceFile = (fileName: string, size: number) =>
    createLazyExternalPatchFile(fileName, { cleanup: releaseSource, filePath: `/work/${fileName}`, size });
  const assets = romNames.map((fileName) => ({
    file: createSourceFile(fileName, 8),
    fileName,
    id: fileName,
    kind: "rom",
    patchable: true,
    size: 8,
  }));
  mocks.resolvePatchTargets.mockResolvedValue(assets);
  const patched = romNames.map((fileName) => createOutput(`patched-${fileName}`, 8));
  const applyPatch = vi.fn();
  for (const output of patched) applyPatch.mockResolvedValueOnce(output);
  const create = vi.fn();
  const input = {
    inputs: romNames.map((fileName) => ({ fileName, size: 8, source: `/work/${fileName}` })),
    options: { output: { compression: "zip", outputName: "result" } },
    parsedPatches: romNames.map(() => ({ format: "ips" })),
    patches: romNames.map((fileName) => ({ fileName: `${fileName}.ips`, size: 4, source: `/work/${fileName}.ips` })),
    preparedInputAssets: assets,
    preparedPatchFiles: romNames.map((fileName) => createSourceFile(`${fileName}.ips`, 4)),
  };
  const runtime = {
    compression: { create },
    name: "browser",
    output: { createSource: async () => createOutput("result.zip", 4) },
    patch: { applyPatch },
    sidecars: {},
    vfs: { stat: async () => ({ size: 8 }) },
  };
  return { applyPatch, create, patched, releaseSource, run: () => runApplyWorkflow(input as never, runtime as never) };
};

describe("runApplyWorkflow releases the uncompressed patched ROM", () => {
  it.each(["CANCELLED", "WORKER_FAILED"])("when compression ends with %s", async (code) => {
    const { create, patched, releaseSource, run } = arrange(["game.sfc"]);
    create.mockRejectedValue(Object.assign(new Error("compression stopped"), { code }));

    await expect(run()).rejects.toThrow("compression stopped");

    expect(create).toHaveBeenCalledOnce();
    expect(patched[0]?.dispose).toHaveBeenCalledOnce();
    expect(releaseSource).not.toHaveBeenCalled();
  });

  it("of every file when compressing several files fails", async () => {
    const { create, patched, releaseSource, run } = arrange(["one.bin", "two.bin"]);
    create.mockRejectedValue(new Error("storage is full"));

    await expect(run()).rejects.toThrow("storage is full");

    expect(create).toHaveBeenCalledOnce();
    for (const output of patched) expect(output.dispose).toHaveBeenCalledOnce();
    expect(releaseSource).not.toHaveBeenCalled();
  });

  it("of the first file when patching the second one fails", async () => {
    const { applyPatch, create, patched, run } = arrange(["one.bin", "two.bin"]);
    applyPatch.mockReset().mockResolvedValueOnce(patched[0]).mockRejectedValueOnce(new Error("patch failed"));

    await expect(run()).rejects.toThrow("patch failed");

    expect(create).not.toHaveBeenCalled();
    expect(patched[0]?.dispose).toHaveBeenCalledOnce();
  });

  it("once, and keeps the compressed file, when compression finishes", async () => {
    const { create, patched, run } = arrange(["game.sfc"]);
    const compressed = createOutput("result.zip", 4);
    create.mockResolvedValue(compressed);

    await run();

    expect(patched[0]?.dispose).toHaveBeenCalledOnce();
    expect(compressed.dispose).not.toHaveBeenCalled();
  });
});
