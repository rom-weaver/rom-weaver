import { describe, expect, it, vi } from "vitest";

// The test runtime has no filesystem to publish the final output to; everything before that is real.
vi.mock("../../src/lib/apply/patch-apply-service.ts", async () => ({
  ...(await vi.importActual<typeof import("../../src/lib/apply/patch-apply-service.ts")>(
    "../../src/lib/apply/patch-apply-service.ts",
  )),
  toPublicOutput: async (file: { fileName: string; fileSize: number }) => ({
    fileName: file.fileName,
    size: file.fileSize,
  }),
}));

import { createPatchFile } from "../../src/lib/input/binary-service.ts";
import { makeCueAsset, makeGdiAsset, makeTrackAsset } from "../../src/lib/input/input-assets.ts";
import { runApplyWorkflow } from "../../src/lib/apply/workflow.ts";
import type { InputAsset } from "../../src/lib/input/input-assets.ts";
import type { WorkflowRuntime } from "../../src/types/workflow-runtime-adapter.ts";

// The same sheets and expectations as the CLI test
// `patch_apply_dcp_declares_the_raw_track_for_every_source_sector_layout`.
const dcpSheetText = (extension: "gdi" | "cue", dataTrack: string) =>
  extension === "gdi"
    ? `3\n1 0 4 2352 track01.bin 0\n2 8 0 2352 track02.bin 0\n3 45000 4 ${dataTrack} track03.bin 0\n`
    : [
        'REM SINGLE-DENSITY AREA\nFILE "track01.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n',
        'FILE "track02.bin" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n',
        `REM HIGH-DENSITY AREA\nFILE "track03.bin" BINARY\n  TRACK 03 ${dataTrack}\n    INDEX 01 00:00:00\n`,
      ].join("");

const SHEET_CASES = [
  ["gdi cooked", "gdi", "2048", "2352"],
  ["gdi raw", "gdi", "2352", "2352"],
  ["cue MODE1/2048", "cue", "MODE1/2048", "MODE1/2352"],
  ["cue MODE2/2048", "cue", "MODE2/2048", "MODE1/2352"],
  ["cue MODE2/2336", "cue", "MODE2/2336", "MODE1/2352"],
  ["cue MODE2/2352", "cue", "MODE2/2352", "MODE1/2352"],
  ["cue MODE1/2352", "cue", "MODE1/2352", "MODE1/2352"],
] as const;

const TRACK_NAMES = ["track01.bin", "track02.bin", "track03.bin"];

const makeDisc = async (extension: "gdi" | "cue", sheetText: string): Promise<InputAsset[]> => {
  const sheetName = `disc.${extension}`;
  const sheetFile = await createPatchFile(new File([sheetText], sheetName), sheetName);
  const sheet =
    extension === "gdi"
      ? makeGdiAsset("sheet", sheetName, sheetFile, "group", sheetText)
      : makeCueAsset("sheet", sheetName, sheetFile, "group", sheetText);
  sheetFile.metadata = { ...sheetFile.metadata, format: "GD-ROM" };
  const tracks = await Promise.all(
    TRACK_NAMES.map(async (name, index) =>
      makeTrackAsset(
        `track${index + 1}`,
        name,
        await createPatchFile(new File([`bytes of ${name}`], name), name),
        "group",
        {},
      ),
    ),
  );
  return [sheet, ...tracks];
};

// Records what each output path hands the runtime: archive entries (folder and ZIP output) and the
// sheet the CHD is created from.
const makeRuntime = () => {
  const outputs: { archiveSheets: Map<string, string>; chdSheet?: string } = { archiveSheets: new Map() };
  const create = vi.fn(async (request: Record<string, unknown>) => {
    const source = request.source as File | undefined;
    if (request.format === "chd" && source) outputs.chdSheet = await source.text();
    const entries = (request.entries as Array<{ data?: Uint8Array; file?: Blob; fileName: string }> | undefined) ?? [];
    for (const entry of entries.filter(({ fileName }) => /\.(cue|gdi)$/i.test(fileName)))
      outputs.archiveSheets.set(
        entry.fileName,
        entry.file ? await entry.file.text() : new TextDecoder().decode(entry.data),
      );
    return { output: { data: new Uint8Array([1]), fileName: `patched.${String(request.format)}`, size: 1 } };
  });
  const applyDcpPatch = vi.fn(async () => ({
    output: { data: new Uint8Array(2352), fileName: "rebuilt.bin", size: 2352 },
    trackFileName: "track03.bin",
    warnings: [],
  }));
  const runtime = {
    compression: { create },
    name: "browser",
    patch: { applyDcpPatch },
    sidecars: {},
    vfs: { stat: vi.fn(async () => ({ size: 20 })) },
  } as unknown as WorkflowRuntime;
  return { outputs, runtime };
};

const applyDcp = async ({
  compression,
  declared,
  extension,
  sheetText = dcpSheetText(extension, declared),
}: {
  compression: "zip" | "chd";
  declared: string;
  extension: "gdi" | "cue";
  sheetText?: string;
}) => {
  const assets = await makeDisc(extension, sheetText);
  const patch = await createPatchFile(new File(["dcp"], "game.dcp"), "game.dcp");
  const { outputs, runtime } = makeRuntime();
  await runApplyWorkflow(
    {
      inputs: { fileName: `disc.${extension}`, size: 1, source: `/work/disc.${extension}` },
      options: { output: { compression, outputName: "patched" } },
      parsedPatches: [{}],
      patches: [{ fileName: "game.dcp", size: 3, source: "/work/game.dcp" }],
      preparedInputAssets: assets,
      preparedPatchFiles: [patch],
    } as never,
    runtime,
  );
  return outputs;
};

describe("runApplyWorkflow with a DCP patch", () => {
  describe.each(["zip", "chd"] as const)("%s output", (compression) => {
    it.each(SHEET_CASES)(
      "declares the rebuilt raw track for a %s source",
      async (_name, extension, declared, expected) => {
        const outputs = await applyDcp({ compression, declared, extension });
        const sheet = compression === "chd" ? outputs.chdSheet : outputs.archiveSheets.get(`disc.${extension}`);
        expect(sheet).toBe(dcpSheetText(extension, expected));
      },
    );
  });

  it.each(["zip", "chd"] as const)(
    "finds the rebuilt track by base name, ignoring case, in %s output",
    async (compression) => {
      const sheet = (mode: string) => dcpSheetText("cue", mode).replace("track03.bin", "data/Track03.BIN");
      const outputs = await applyDcp({
        compression,
        declared: "MODE2/2352",
        extension: "cue",
        sheetText: sheet("MODE2/2352"),
      });
      expect(compression === "chd" ? outputs.chdSheet : outputs.archiveSheets.get("disc.cue")).toBe(
        sheet("MODE1/2352"),
      );
    },
  );
});
