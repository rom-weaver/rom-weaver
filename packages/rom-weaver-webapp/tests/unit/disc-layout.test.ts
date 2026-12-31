import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { planDiscLayout, readDiscSets } from "../../src/lib/disc/disc-model.ts";
import { applyDiscLayout, layOutDiscFiles, nameDiscFiles, readOutputDiscs } from "../../src/lib/disc/disc-rewrite.ts";
import { createPatchFile } from "../../src/lib/input/binary-service.ts";
import type { InputAsset } from "../../src/lib/input/input-assets.ts";
import { buildSessionOutputFiles } from "../../src/lib/output/output-build-service.ts";
import { createLocalizer } from "../../src/presentation/localization/index.ts";
import { readApplyDiscs } from "../../src/public/react/apply-disc-options.ts";
import { buildDiscOptions } from "../../src/public/react/components/ds/disc-card.tsx";
import type { WorkflowRuntime } from "../../src/types/workflow-runtime-adapter.ts";
import type { PublicOutput } from "../../src/types/workflow-runtime-types.ts";
import { readDiscRunFiles, selectConvertDisc } from "../../src/webapp/components/convert-disc.ts";

const SECTOR = 2352;

const file = (name: string, content: string | number) =>
  new File([typeof content === "number" ? new Uint8Array(content * SECTOR) : content], name);

const twoFileCue = [
  'FILE "g (Track 1).bin" BINARY',
  "  TRACK 01 MODE1/2352",
  "    INDEX 01 00:00:00",
  'FILE "g (Track 2).bin" BINARY',
  "  TRACK 02 AUDIO",
  "    INDEX 01 00:00:00",
].join("\n");

const oneFileCue = [
  'FILE "g.bin" BINARY',
  "  TRACK 01 MODE1/2352",
  "    INDEX 01 00:00:00",
  "  TRACK 02 AUDIO",
  "    INDEX 01 00:00:03",
].join("\n");

const splitSet = () => [file("g.cue", twoFileCue), file("g (Track 1).bin", 3), file("g (Track 2).bin", 2)];

const publicOutput = (content: File): PublicOutput & { dispose: ReturnType<typeof vi.fn> } =>
  ({
    dispose: vi.fn(async () => undefined),
    fileName: content.name,
    path: `/work/${content.name}`,
    size: content.size,
    vfs: { getFile: async () => content },
  }) as never;

const extract = vi.fn();
const compression = { extract } as unknown as WorkflowRuntime["compression"];
const merged = () => [publicOutput(file("g.cue", oneFileCue)), publicOutput(file("g.bin", 5))];

beforeEach(() => {
  extract.mockReset();
  extract.mockImplementation(async () => ({ outputs: merged() }));
});

describe("disc sets", () => {
  it("measures tracks and leaves unrelated files aside", async () => {
    const notes = file("notes.txt", "x");
    const { discs, others } = await readDiscSets([...splitSet(), notes]);
    expect(discs[0]?.tracks.map((track) => track.size)).toEqual([3 * SECTOR, 2 * SECTOR]);
    expect(others).toEqual([notes]);

    const shared = await readDiscSets([file("g.cue", oneFileCue), file("g.bin", 5)]);
    expect(shared.discs[0]?.tracks.map((track) => track.size)).toEqual([3 * SECTOR, 2 * SECTOR]);
  });

  // The writer keeps the gap after track 1, and leaves the one before the high-density area to a REM line.
  it.each([
    { sectorBytes: SECTOR, order: [0, 1, 2] },
    { sectorBytes: 2048, order: [2, 0, 1] },
  ])("lists a merged GDI BIN with its gaps ($sectorBytes-byte track 1)", async ({ sectorBytes, order }) => {
    const lines = [`1 0 4 ${sectorBytes} t1.bin 0`, "2 450 0 2352 t2.bin 0", "3 45000 4 2352 t3.bin 0"];
    const { discs } = await readDiscSets([
      file("g.gdi", ["3", ...order.map((index) => lines[index])].join("\n")),
      new File([new Uint8Array(8 * sectorBytes)], "t1.bin"),
      file("t2.bin", 12),
      file("t3.bin", 16),
    ]);
    const [disc] = discs;
    if (!disc) throw new Error("no disc");

    const sizes = (split: boolean) => planDiscLayout(disc, split, true).outputs.map((output) => output.size);
    // 450 sectors up to track 2, then 12 and 16.
    expect(sizes(false)).toEqual([null, 450 * sectorBytes + 28 * SECTOR]);
    expect(sizes(true)).toEqual([null, 8 * sectorBytes, 12 * SECTOR, 16 * SECTOR]);
  });

  // Sizes are what the Rust writer writes: only neighbouring tracks share a file.
  it.each([
    { files: ["a", "b", "a"], sizes: [5, 2, 5] },
    { files: ["b", "a", "a"], sizes: [2, 3, 0] },
    { files: ["a", "a", "b"], sizes: [3, 5, 2] },
  ])("measures tracks on the files $files", async ({ files, sizes }) => {
    const cue = files.flatMap((name, index) => [
      `FILE "${name}.bin" BINARY`,
      `  TRACK 0${index + 1} AUDIO`,
      `    INDEX 01 00:00:0${files[index - 1] === name ? 3 : 0}`,
    ]);
    const { discs } = await readDiscSets([file("g.cue", cue.join("\n")), file("a.bin", 5), file("b.bin", 2)]);
    expect(discs[0]?.tracks.map((track) => track.size)).toEqual(sizes.map((sectors) => sectors * SECTOR));
  });

  it("keeps a sheet with no readable track as an ordinary file", async () => {
    const empty = file("empty.cue", "REM nothing");
    const { discs, others } = await readDiscSets([empty]);
    expect(discs).toEqual([]);
    expect(others).toEqual([empty]);
  });

  it("reports the files a sheet names that were not supplied", async () => {
    const { discs } = await readDiscSets(splitSet().slice(0, 2));
    expect(discs[0]?.missing).toEqual(["g (Track 2).bin"]);
    expect(discs[0]?.tracks[1]?.size).toBeNull();
  });

  it("warns when merging a Dreamcast GDI or splitting a CUE without INDEX 00", async () => {
    const gdi = file("d.gdi", "2\n1 0 4 2352 track01.bin 0\n2 45000 4 2352 track02.bin 0\n");
    const dreamcast = (await readDiscSets([gdi, file("track01.bin", 1), file("track02.bin", 1)])).discs[0];
    const cue = (await readDiscSets([file("g.cue", oneFileCue), file("g.bin", 5)])).discs[0];
    if (!(dreamcast && cue)) throw new Error("expected two discs");

    expect(planDiscLayout(dreamcast, false).warnings).toEqual(["dreamcastMerge"]);
    expect(planDiscLayout(dreamcast, true).warnings).toEqual([]);
    expect(planDiscLayout(cue, true).warnings).toEqual(["noIndex00"]);
    expect(planDiscLayout(cue, true).outputs.map((output) => output.name)).toEqual([
      "g.cue",
      "g (Track 1).bin",
      "g (Track 2).bin",
    ]);
  });
});

describe("disc rewrite", () => {
  it("merges extracted tracks and keeps other outputs", async () => {
    const extra = publicOutput(file("notes.txt", "x"));
    const result = await applyDiscLayout([...splitSet().map(publicOutput), extra], { compression, split: false });

    expect(extract).toHaveBeenCalledWith(expect.objectContaining({ options: { chdSplitBin: false } }));
    expect(result.outputs.map((output) => output.fileName)).toEqual(["notes.txt", "g.cue", "g.bin"]);
    expect(result.created).toHaveLength(2);
  });

  it("leaves a disc that is already in the layout or has missing tracks", async () => {
    await applyDiscLayout(splitSet().map(publicOutput), { compression, split: true });
    await layOutDiscFiles(splitSet().slice(0, 2), { compression, split: false });
    expect(extract).not.toHaveBeenCalled();
  });

  it("keeps two sheets that share files as they are, each file once", async () => {
    const files = [...splitSet(), file("other.cue", twoFileCue)];
    const laid = await layOutDiscFiles(files, { compression, split: false });
    expect(laid.files.map((entry) => entry.name).sort()).toEqual(files.map((entry) => entry.name).sort());
    const outputs = files.map(publicOutput);
    expect((await applyDiscLayout(outputs, { compression, split: false })).outputs).toEqual(outputs);
    expect(extract).not.toHaveBeenCalled();
  });

  const gdi = '2\n1 0 4 2352 "g (Track 1).bin" 0\n2 45000 0 2352 "g (Track 2).bin" 0\n';

  it("keeps shared tracks when Convert selects a differently named GDI", async () => {
    const outputs = [...splitSet(), file("other.gdi", gdi)].map(publicOutput);
    const selected = await selectConvertDisc(createLocalizer("en"), outputs);
    expect(selected?.outputs).toEqual(outputs.slice(1));
  });

  it("drops the CUE of a pair in a subfolder and ignores macOS metadata sheets", async () => {
    const inFolder = (folder: string) => (content: File) => ({
      ...publicOutput(content),
      relativePath: `${folder}/${content.name}`,
    });
    const disc = [...splitSet(), file("g.gdi", gdi)].map(inFolder("Game"));
    const twins = [file("._g.cue", 4), file("._g.gdi", 4)].map(inFolder("__MACOSX"));
    const selected = await selectConvertDisc(createLocalizer("en"), [...disc, ...twins]);
    expect(selected?.outputs).toEqual([...disc.slice(1), ...twins]);
  });

  it("keeps the CUE when the GDI beside it misses a track", async () => {
    const outputs = [...splitSet(), file("g.gdi", "1\n1 0 4 2352 absent.bin 0\n")].map(publicOutput);
    expect(await selectConvertDisc(createLocalizer("en"), outputs)).toBeUndefined();
  });

  it("replaces each CUE that a GDI of the same disc covers and keeps the other discs", async () => {
    const oneTrack = (track: string) => `1\n1 0 4 2352 ${track} 0\n`;
    const outputs = [
      ...splitSet(),
      file("g.gdi", gdi),
      file("other.cue", oneFileCue.replace("g.bin", "o.bin")),
      file("o.bin", 5),
      file("other.gdi", oneTrack("gd.bin")),
      file("gd.bin", 4),
      file("alone.cue", oneFileCue.replace("g.bin", "alone.bin")),
      file("alone.bin", 5),
    ].map(publicOutput);
    const selected = await selectConvertDisc(createLocalizer("en"), outputs);
    expect(selected?.outputs.map((output) => output.fileName)).toEqual([
      "g (Track 1).bin",
      "g (Track 2).bin",
      "g.gdi",
      "other.gdi",
      "gd.bin",
      "alone.cue",
      "alone.bin",
    ]);
    expect(selected?.warnings).toHaveLength(2);
  });

  it("pairs same-named sheets only within one folder and names the folder", async () => {
    const inFolder = (folder: string) => (content: File) => ({
      ...publicOutput(content),
      relativePath: `${folder}/${content.name}`,
    });
    const cueSet = splitSet();
    const gdiSet = [file("g.gdi", "1\n1 0 4 2352 gd.bin 0\n"), file("gd.bin", 4)];
    const apart = [...cueSet.map(inFolder("a")), ...gdiSet.map(inFolder("b"))];
    expect(await selectConvertDisc(createLocalizer("en"), apart)).toBeUndefined();

    const both = ["1", "2"].flatMap((folder) => [...cueSet, ...gdiSet].map(inFolder(folder)));
    const selected = await selectConvertDisc(createLocalizer("en"), both);
    expect(selected?.warnings).toEqual([
      expect.stringContaining("Used 1/g.gdi instead of 1/g.cue"),
      expect.stringContaining("Used 2/g.gdi instead of 2/g.cue"),
    ]);
  });

  it("keeps two distinct discs in Convert", async () => {
    const outputs = [...splitSet(), file("other.gdi", "1\n1 0 4 2352 other.bin 0\n"), file("other.bin", 3)].map(
      publicOutput,
    );
    expect(await selectConvertDisc(createLocalizer("en"), outputs)).toBeUndefined();
  });

  it("shows two sheets that share files as unchanged, each file once", async () => {
    const { discs } = await readDiscSets([...splitSet(), file("g.gdi", gdi)]);
    const options = buildDiscOptions(createLocalizer("en"), {
      discs,
      format: "raw",
      onChange: () => undefined,
      outputName: "g",
      split: false,
    });
    expect(options.rows.map((row) => row.name).sort()).toEqual(
      ["g (Track 1).bin", "g (Track 2).bin", "g.cue", "g.gdi"].sort(),
    );
    const markup = renderToStaticMarkup(options.field);
    expect(markup).toContain("2 BINs in, 2 BINs out.");
  });

  it.each([
    { case: "a BIN another sheet names", extra: [file("h.cue", oneFileCue), file("g.bin", 5)] },
    { case: "a BIN that belongs to no sheet", extra: [file("G.BIN", 5)] },
  ])("keeps a disc whose merged name would take $case", async ({ extra }) => {
    const files = [...splitSet(), ...extra];
    const laid = await layOutDiscFiles(files, { compression, split: false });
    expect(extract).not.toHaveBeenCalled();
    expect(laid.files.map((entry) => entry.name).sort()).toEqual(files.map((entry) => entry.name).sort());
  });

  it("keeps a disc whose sheet the engine rejects, and says so", async () => {
    extract.mockRejectedValue(Object.assign(new Error("unsupported directive `CDTEXTFILE`"), { kind: "validation" }));
    const laid = await layOutDiscFiles(splitSet(), { compression, split: false });
    expect(laid.files.map((entry) => entry.name).sort()).toEqual(
      splitSet()
        .map((entry) => entry.name)
        .sort(),
    );
    expect(laid.warnings).toEqual(["Kept g.cue as stored: unsupported directive `CDTEXTFILE`"]);
    const outputs = splitSet().map(publicOutput);
    expect((await applyDiscLayout(outputs, { compression, split: false })).outputs).toEqual(outputs);
  });

  it("gives CHD output the container's disc as stored, and other outputs the chosen layout", async () => {
    const extracted = { outputs: merged(), source: splitSet().map(publicOutput) };
    const read = async (format: string) => {
      const run = await readDiscRunFiles({ extracted, files: [], format, isContainer: true, split: false });
      return run.files.map((entry) => entry.name);
    };
    expect(await read("chd")).toEqual(splitSet().map((entry) => entry.name));
    expect(await read("zip")).toEqual(["g.cue", "g.bin"]);
  });

  const inFolder = (folder: string, content: File): PublicOutput => ({
    ...publicOutput(content),
    relativePath: `${folder}${content.name}`,
  });

  it("lists and saves two discs that share file names under their folders", async () => {
    const outputs = ["a/", "b/"].flatMap((folder) =>
      [file("g.cue", oneFileCue), file("g.bin", 5)].map((content) => inFolder(folder, content)),
    );
    const { rows } = buildDiscOptions(createLocalizer("en"), {
      discs: await readOutputDiscs(outputs),
      format: "raw",
      onChange: () => undefined,
      outputName: "two",
      split: false,
    });
    const names = ["a/g.cue", "a/g.bin", "b/g.cue", "b/g.bin"];
    expect(rows.map((row) => row.name)).toEqual(names);

    const extracted = { outputs, source: outputs };
    const run = await readDiscRunFiles({ extracted, files: [], format: "zip", isContainer: true, split: false });
    expect(run.files.map((entry) => entry.name)).toEqual(names);
  });

  it.each([
    { case: "with several discs", extra: [file("h.cue", oneFileCue.replace("g.bin", "h.bin")), file("h.bin", 5)] },
    { case: "when another file has the name", extra: [file("OUT.cue", "REM nothing")] },
  ])("keeps disc file names $case", async ({ extra }) => {
    const files = [...splitSet(), ...extra];
    expect(await nameDiscFiles(files, "out")).toEqual(files);
  });

  it("renames the GDI sheet and keeps its track names", async () => {
    const text = '2\n1 0 4 2352 track01.bin 0\n2 600 0 2352 "track 02.raw" 0\n';
    const set = [file("d.gdi", text), file("track01.bin", 1), file("track 02.raw", 1)];
    const named = await nameDiscFiles(set, "Pokémon #2");
    expect(named.map((entry) => entry.name)).toEqual(["Pokémon #2.gdi", "track01.bin", "track 02.raw"]);
    expect(await named[0]?.text()).toBe(text);
  });

  it("disposes what it wrote when a later disc fails", async () => {
    const written = merged();
    extract.mockResolvedValueOnce({ outputs: written }).mockRejectedValueOnce(new Error("boom"));
    const second = [
      file("h.cue", twoFileCue.replaceAll("g (", "h (")),
      file("h (Track 1).bin", 1),
      file("h (Track 2).bin", 1),
    ];

    await expect(layOutDiscFiles([...splitSet(), ...second], { compression, split: false })).rejects.toThrow("boom");
    for (const output of written) expect(output.dispose).toHaveBeenCalledOnce();
  });
});

describe("Apply disc output", () => {
  const asset = async (kind: InputAsset["kind"], source: File): Promise<InputAsset> => ({
    file: await createPatchFile(source, source.name),
    fileName: source.name,
    groupId: "disc",
    id: source.name,
    kind,
    patchable: kind === "track",
    size: source.size,
  });

  const save = async (splitBin: boolean | undefined, outputName?: string, sheets: InputAsset[] = []) => {
    const [cue, ...tracks] = splitSet() as [File, File, File];
    const trackAssets = await Promise.all(tracks.map((track) => asset("track", track)));
    const assets = [await asset("cue", cue), ...sheets, ...trackAssets];
    type Request = { entries: Array<{ file?: File; filename?: string }> };
    const create = vi.fn(async (_request: Request) => ({
      output: { ...publicOutput(file("g.zip", "zip")), blob: file("g.zip", "zip") },
    }));
    const runtime = { compression: { create, extract } } as unknown as WorkflowRuntime;
    const options = { output: { compression: "zip", outputName, splitBin } } as never;
    await buildSessionOutputFiles(assets, new Map(), options, runtime);
    const request = create.mock.calls[0]?.[0] as Request;
    return { ...request, names: request.entries.map((entry) => entry.filename) };
  };

  it("writes the BIN layout the switch asks for", async () => {
    const { names } = await save(false);
    expect(extract).toHaveBeenCalledOnce();
    expect(names).toEqual(["g.cue", "g.bin"]);
  });

  it.each([
    { splitBin: false, bins: ["game [test].bin"] },
    { splitBin: true, bins: ["game [test] (Track 1).bin", "game [test] (Track 2).bin"] },
  ])("names the saved disc after the output name, split $splitBin", async ({ splitBin, bins }) => {
    const saved = await save(splitBin, "game [test].cue");
    expect(saved.names).toEqual(["game [test].cue", ...bins]);
    const sheet = await saved.entries[0]?.file?.text();
    for (const bin of splitBin ? bins : []) expect(sheet).toContain(`FILE "${bin}" BINARY`);
  });

  it.each([
    { split: false, bins: ["game [test].bin"] },
    { split: true, bins: ["game [test] (Track 1).bin", "game [test] (Track 2).bin"] },
  ])("lists the files the run saves, split $split", ({ split, bins }) => {
    const row = (kind: string, fileName: string, size: number) => ({
      row: { cueText: twoFileCue, info: { fileName }, kind, cueFileName: "g.cue", size },
    });
    const rows = splitSet()
      .slice(1)
      .map((track) => row("track", track.name, track.size));
    const { rows: listed } = buildDiscOptions(createLocalizer("en"), {
      discs: readApplyDiscs([{ kind: "disc", rows } as never], "game [test].cue"),
      format: "raw",
      onChange: () => undefined,
      outputName: "game [test]",
      split,
    });
    expect(listed.map((entry) => entry.name)).toEqual(["game [test].cue", ...bins]);
  });

  const listNames = (rows: unknown[], split: boolean) =>
    buildDiscOptions(createLocalizer("en"), {
      discs: readApplyDiscs([{ kind: "disc", rows } as never], "out"),
      format: "raw",
      onChange: () => undefined,
      outputName: "out",
      split,
    }).rows.map((entry) => entry.name);

  const gdiOfTwo = '2\n1 0 4 2352 "g (Track 1).bin" 0\n2 45000 0 2352 "g (Track 2).bin" 0\n';

  it.each([false, true])("lists a CUE and GDI pair as the run saves it, split %s", async (split) => {
    const rows = splitSet()
      .slice(1)
      .map((track) => ({
        row: {
          cueFileName: "g.cue",
          cueText: twoFileCue,
          gdiFileName: "disc.gdi",
          gdiText: gdiOfTwo,
          info: { fileName: track.name },
          kind: "track",
          size: track.size,
        },
      }));
    const saved = await save(split, "out", [await asset("gdi", file("disc.gdi", gdiOfTwo))]);
    expect(extract).not.toHaveBeenCalled();
    const byName = (names: unknown[]) => names.map(String).sort((a, b) => a.localeCompare(b));
    expect(byName(listNames(rows, split))).toEqual(byName(saved.names));
  });

  it("lists the track names the engine gives a split GDI", () => {
    const text = "2\n1 0 4 2352 g.bin 0\n2 3 0 2352 g.bin 7056\n";
    const row = { gdiFileName: "g.gdi", gdiText: text, info: { fileName: "g.bin" }, kind: "track", size: 5 * SECTOR };
    expect(listNames([{ row }], true)).toEqual(["out.gdi", "g (Track 1).bin", "g (Track 2).bin"]);
  });

  it("keeps the input layout when no layout is asked for", async () => {
    expect((await save(undefined)).names).toContain("g (Track 2).bin");
    expect(extract).not.toHaveBeenCalled();
  });
});
