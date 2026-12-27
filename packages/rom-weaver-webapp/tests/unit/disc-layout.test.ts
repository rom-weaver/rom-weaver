import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { planDiscLayout, readDiscSets } from "../../src/lib/disc/disc-model.ts";
import { applyDiscLayout, layOutDiscFiles } from "../../src/lib/disc/disc-rewrite.ts";
import { createPatchFile } from "../../src/lib/input/binary-service.ts";
import type { InputAsset } from "../../src/lib/input/input-assets.ts";
import { buildSessionOutputFiles } from "../../src/lib/output/output-build-service.ts";
import { createLocalizer } from "../../src/presentation/localization/index.ts";
import { buildDiscOptions } from "../../src/public/react/components/ds/disc-card.tsx";
import type { WorkflowRuntime } from "../../src/types/workflow-runtime-adapter.ts";
import type { PublicOutput } from "../../src/types/workflow-runtime-types.ts";
import { readDiscRunFiles } from "../../src/webapp/components/convert-disc.ts";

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
    const result = await applyDiscLayout([...splitSet().map(publicOutput), extra], false, compression);

    expect(extract).toHaveBeenCalledWith(expect.objectContaining({ options: { chdSplitBin: false } }));
    expect(result.outputs.map((output) => output.fileName)).toEqual(["notes.txt", "g.cue", "g.bin"]);
    expect(result.created).toHaveLength(2);
  });

  it("leaves a disc that is already in the layout or has missing tracks", async () => {
    await applyDiscLayout(splitSet().map(publicOutput), true, compression);
    await layOutDiscFiles(splitSet().slice(0, 2), false, compression);
    expect(extract).not.toHaveBeenCalled();
  });

  it("keeps two sheets that share files as they are, each file once", async () => {
    const files = [...splitSet(), file("other.cue", twoFileCue)];
    const laid = await layOutDiscFiles(files, false, compression);
    expect(laid.files.map((entry) => entry.name).sort()).toEqual(files.map((entry) => entry.name).sort());
    const outputs = files.map(publicOutput);
    expect((await applyDiscLayout(outputs, false, compression)).outputs).toEqual(outputs);
    expect(extract).not.toHaveBeenCalled();
  });

  const gdi = '2\n1 0 4 2352 "g (Track 1).bin" 0\n2 45000 0 2352 "g (Track 2).bin" 0\n';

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
    const laid = await layOutDiscFiles(files, false, compression);
    expect(extract).not.toHaveBeenCalled();
    expect(laid.files.map((entry) => entry.name).sort()).toEqual(files.map((entry) => entry.name).sort());
  });

  it("keeps a disc whose sheet the engine rejects, and says so", async () => {
    extract.mockRejectedValue(Object.assign(new Error("unsupported directive `CDTEXTFILE`"), { kind: "validation" }));
    const laid = await layOutDiscFiles(splitSet(), false, compression);
    expect(laid.files.map((entry) => entry.name).sort()).toEqual(
      splitSet()
        .map((entry) => entry.name)
        .sort(),
    );
    expect(laid.warnings).toEqual(["Kept g.cue as stored: unsupported directive `CDTEXTFILE`"]);
    const outputs = splitSet().map(publicOutput);
    expect((await applyDiscLayout(outputs, false, compression)).outputs).toEqual(outputs);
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

  it("disposes what it wrote when a later disc fails", async () => {
    const written = merged();
    extract.mockResolvedValueOnce({ outputs: written }).mockRejectedValueOnce(new Error("boom"));
    const second = [
      file("h.cue", twoFileCue.replaceAll("g (", "h (")),
      file("h (Track 1).bin", 1),
      file("h (Track 2).bin", 1),
    ];

    await expect(layOutDiscFiles([...splitSet(), ...second], false, compression)).rejects.toThrow("boom");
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

  const save = async (splitBin: boolean | undefined) => {
    const [cue, ...tracks] = splitSet() as [File, File, File];
    const assets = [await asset("cue", cue), ...(await Promise.all(tracks.map((track) => asset("track", track))))];
    const create = vi.fn(async (_request: { entries: Array<{ fileName?: string; filename?: string }> }) => ({
      output: { ...publicOutput(file("g.zip", "zip")), blob: file("g.zip", "zip") },
    }));
    const runtime = { compression: { create, extract } } as unknown as WorkflowRuntime;
    await buildSessionOutputFiles(assets, new Map(), { output: { compression: "zip", splitBin } } as never, runtime);
    return JSON.stringify(create.mock.calls[0]?.[0]);
  };

  it("writes the BIN layout the switch asks for", async () => {
    const archived = await save(false);
    expect(extract).toHaveBeenCalledOnce();
    expect(archived).toContain('"g.bin"');
    expect(archived).not.toContain("(Track 2)");
  });

  it("keeps the input layout when no layout is asked for", async () => {
    expect(await save(undefined)).toContain("(Track 2)");
    expect(extract).not.toHaveBeenCalled();
  });
});
