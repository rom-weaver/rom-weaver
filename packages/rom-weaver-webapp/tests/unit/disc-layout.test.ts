import { beforeEach, describe, expect, it, vi } from "vitest";
import { planDiscLayout, readDiscSets } from "../../src/lib/disc/disc-model.ts";
import { applyDiscLayout, layOutDiscFiles } from "../../src/lib/disc/disc-rewrite.ts";
import { createPatchFile } from "../../src/lib/input/binary-service.ts";
import type { InputAsset } from "../../src/lib/input/input-assets.ts";
import { buildSessionOutputFiles } from "../../src/lib/output/output-build-service.ts";
import type { WorkflowRuntime } from "../../src/types/workflow-runtime-adapter.ts";
import type { PublicOutput } from "../../src/types/workflow-runtime-types.ts";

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
