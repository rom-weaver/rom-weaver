import { describe, expect, it, vi } from "vitest";

// The test runtime cannot publish output and stubs the DCP engine and compression.
// The sheet handling runs as written.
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

// Uses the same sheets and expectations as the CLI test
// `patch_apply_dcp_declares_the_raw_track_for_every_source_sector_layout`.
const dcpSheetText = (
  extension: "gdi" | "cue",
  dataTrack: string,
  firstTrack = extension === "gdi" ? "2352" : "MODE1/2352",
) =>
  extension === "gdi"
    ? `3\n1 0 4 ${firstTrack} track01.bin 0\n2 8 0 2352 track02.bin 0\n3 45000 4 ${dataTrack} track03.bin 0\n`
    : [
        `REM SINGLE-DENSITY AREA\nFILE "track01.bin" BINARY\n  TRACK 01 ${firstTrack}\n    INDEX 01 00:00:00\n`,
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

type SheetSpec = { bytes?: Uint8Array; extension: "gdi" | "cue"; groupId?: string; name?: string; text: string };

const makeDisc = async (sheetSpecs: SheetSpec[]): Promise<InputAsset[]> => {
  const sheets = await Promise.all(
    sheetSpecs.map(async ({ bytes, extension, groupId = "group", name = "disc", text }) => {
      const sheetName = `${name}.${extension}`;
      const sheetFile = await createPatchFile(new File([bytes ?? text], sheetName), sheetName);
      const sheetId = `sheet-${name}-${extension}`;
      const sheet =
        extension === "gdi"
          ? makeGdiAsset(sheetId, sheetName, sheetFile, groupId, text)
          : makeCueAsset(sheetId, sheetName, sheetFile, groupId, text);
      sheetFile.metadata = { ...sheetFile.metadata, format: "GD-ROM" };
      return sheet;
    }),
  );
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
  return [...sheets, ...tracks];
};

// Records what each output path hands the runtime: the archive entries (ZIP and 7z output) and the CHD source sheet.
const makeRuntime = () => {
  const outputs: { archiveSheets: Map<string, Uint8Array>; chdSheet?: Uint8Array } = { archiveSheets: new Map() };
  const readBytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
  const create = vi.fn(async (request: Record<string, unknown>) => {
    const source = request.source as File | undefined;
    if (request.format === "chd" && source) outputs.chdSheet = await readBytes(source);
    const entries = (request.entries as Array<{ data?: Uint8Array; file?: Blob; fileName: string }> | undefined) ?? [];
    for (const entry of entries.filter(({ fileName }) => /\.(cue|gdi)$/i.test(fileName)))
      outputs.archiveSheets.set(entry.fileName, entry.file ? await readBytes(entry.file) : (entry.data as Uint8Array));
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

const applyDcp = async ({ compression, sheets }: { compression: "zip" | "chd"; sheets: SheetSpec[] }) => {
  const assets = await makeDisc(sheets);
  const patch = await createPatchFile(new File(["dcp"], "game.dcp"), "game.dcp");
  const { outputs, runtime } = makeRuntime();
  await runApplyWorkflow(
    {
      inputs: { fileName: "disc.gdi", size: 1, source: "/work/disc.gdi" },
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

const decode = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder().decode(bytes) : undefined);

const outputSheet = (
  outputs: Awaited<ReturnType<typeof applyDcp>>,
  compression: "zip" | "chd",
  extension: "gdi" | "cue",
) => (compression === "chd" ? outputs.chdSheet : outputs.archiveSheets.get(`disc.${extension}`));

describe("runApplyWorkflow with a DCP patch", () => {
  describe.each(["zip", "chd"] as const)("%s output", (compression) => {
    it.each(SHEET_CASES)(
      "declares the rebuilt raw track for a %s source",
      async (_name, extension, declared, expected) => {
        const outputs = await applyDcp({
          compression,
          sheets: [{ extension, text: dcpSheetText(extension, declared) }],
        });
        expect(decode(outputSheet(outputs, compression, extension))).toBe(dcpSheetText(extension, expected));
      },
    );

    it("finds the rebuilt track by base name, ignoring case", async () => {
      const sheet = (mode: string) => dcpSheetText("cue", mode).replace("track03.bin", "data/Track03.BIN");
      const outputs = await applyDcp({ compression, sheets: [{ extension: "cue", text: sheet("MODE2/2352") }] });
      expect(decode(outputSheet(outputs, compression, "cue"))).toBe(sheet("MODE1/2352"));
    });

    it.each([
      ["gdi", "2048", "2352"],
      ["cue", "MODE1/2048", "MODE1/2352"],
    ] as const)("keeps a cooked track that is not the rebuilt one in a %s", async (extension, cooked, raw) => {
      const outputs = await applyDcp({
        compression,
        sheets: [{ extension, text: dcpSheetText(extension, cooked, cooked) }],
      });
      expect(decode(outputSheet(outputs, compression, extension))).toBe(dcpSheetText(extension, raw, cooked));
    });

    // A text round trip drops a byte order mark. It also turns non-UTF-8 bytes into U+FFFD.
    it.each([
      ["a byte order mark", (body: Uint8Array) => new Uint8Array([0xef, 0xbb, 0xbf, ...body])],
      ["a non-UTF-8 byte", (body: Uint8Array) => new Uint8Array([...body, 0xe9])],
    ] as const)("keeps the bytes of a raw GDI with %s", async (_name, withExtraBytes) => {
      const text = dcpSheetText("gdi", "2352");
      const bytes = withExtraBytes(new TextEncoder().encode(text));
      const outputs = await applyDcp({ compression, sheets: [{ bytes, extension: "gdi", text }] });
      expect(outputSheet(outputs, compression, "gdi")).toEqual(bytes);
    });
  });

  it("declares the raw track in every sheet of the disc group", async () => {
    const outputs = await applyDcp({
      compression: "zip",
      sheets: [
        { extension: "gdi", text: dcpSheetText("gdi", "2048") },
        { extension: "cue", text: dcpSheetText("cue", "MODE1/2048") },
      ],
    });
    expect(decode(outputs.archiveSheets.get("disc.gdi"))).toBe(dcpSheetText("gdi", "2352"));
    expect(decode(outputs.archiveSheets.get("disc.cue"))).toBe(dcpSheetText("cue", "MODE1/2352"));
  });

  it("leaves the sheets of another disc group unchanged", async () => {
    const decoy = { groupId: "other-group", name: "other" } as const;
    const outputs = await applyDcp({
      compression: "zip",
      sheets: [
        { extension: "gdi", text: dcpSheetText("gdi", "2048") },
        { extension: "cue", text: dcpSheetText("cue", "MODE1/2048") },
        { ...decoy, extension: "gdi", text: dcpSheetText("gdi", "2048") },
        { ...decoy, extension: "cue", text: dcpSheetText("cue", "MODE1/2048") },
      ],
    });
    expect(decode(outputs.archiveSheets.get("disc.gdi"))).toBe(dcpSheetText("gdi", "2352"));
    expect(decode(outputs.archiveSheets.get("disc.cue"))).toBe(dcpSheetText("cue", "MODE1/2352"));
    expect(decode(outputs.archiveSheets.get("other.gdi"))).toBe(dcpSheetText("gdi", "2048"));
    expect(decode(outputs.archiveSheets.get("other.cue"))).toBe(dcpSheetText("cue", "MODE1/2048"));
  });
});
