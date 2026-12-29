import { describe, expect, it, vi } from "vitest";

import {
  attachIngestPatchRequirements,
  inheritIngestPatchRequirements,
} from "../../src/lib/apply/patch-apply-service.ts";
import {
  createLazyPatchFile,
  getPatchFileBlob,
  getPatchFileBytes,
  getPatchFileHandle,
} from "../../src/lib/input/binary-service.ts";
import { shouldIdentifySource, skipSourceIdentification } from "../../src/lib/input/input-identification-policy.ts";
import {
  prepareInput,
  prepareInputAssets,
  prepareInputFile,
  prepareMultipleDirectInputAssets,
} from "../../src/lib/input/input-preparation-service.ts";
import { setWeaveRomProvenance } from "../../src/lib/input/weave-rom-provenance.ts";
import { configureBrowserSourcePrimitives } from "../../src/storage/browser/browser-source-primitives.ts";
import type { SourceRef } from "../../src/types/source.ts";

vi.mock("../../src/workers/protocol/browser-opfs-worker-client.ts", () => ({
  readBrowserOpfsPrefix: async () => new Uint8Array(),
}));

configureBrowserSourcePrimitives();

/**
 * How the web app prepares files a person adds: which name and bytes a source gets, how loose disc
 * sheets group with their tracks, and what the engine is asked to read.
 */

const runtime = { name: "browser" as const, sidecars: {} };
const RAW = { input: { containerInputsEnabled: false } } as const;

const file = (name: string, contents: BlobPart = "bytes") => new File([contents], name);
const bytes = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string) => new TextEncoder().encode(text);
const GZIP = bytes(0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0);

const cueSheet = (...tracks: [name: string, mode?: string][]) =>
  tracks
    .map(
      ([name, mode = "MODE1/2352"], index) =>
        `FILE "${name}" BINARY\n  TRACK 0${index + 1} ${mode}\n    INDEX 01 00:00:00\n`,
    )
    .join("");
const gdiSheet = (...tracks: string[]) =>
  [tracks.length, ...tracks.map((name, index) => `${index + 1} ${index * 45000} 4 2352 "${name}" 0`)].join("\n");

const names = (assets: { fileName: string; kind: string }[] | null) =>
  assets?.map((asset) => `${asset.kind}:${asset.fileName}`);

describe("the name a source is staged under", () => {
  const stagedName = async (source: unknown, role: "patch" | "rom" = "rom") =>
    (await prepareInput(source as SourceRef, role, RAW, runtime)).fileName;

  it.each([
    ["trusts a disc image extension over another format's signature", "disc.chd", ascii("RVZ\u0001"), "disc.chd"],
    ["renames a disc image that has the wrong extension", "disc.bin", ascii("MComprHD"), "disc.chd"],
    ["needs the whole signature, not its first bytes", "disc.bin", ascii("MCompr"), "disc.bin"],
    ["needs every signature byte to match", "disc.bin", ascii("MComprHX"), "disc.bin"],
    ["keeps an archive's own extension", "game.gz", GZIP, "game.gz"],
    ["keeps an extension-less file with no known signature", "game", ascii("plain bytes"), "game"],
    ["keeps an empty file", "empty.sfc", bytes(), "empty.sfc"],
  ])("%s", async (_case, name, contents, expected) => {
    expect(await stagedName(file(name, contents))).toBe(expected);
  });

  it("refuses an archive that a ROM extension hides", async () => {
    await expect(stagedName(file("game.sfc", GZIP))).rejects.toThrow(
      "game.sfc must be OPFS/VFS path-backed in browser workflows",
    );
  });

  it("looks past the first bytes for a signature that sits further in", async () => {
    const tar = new Uint8Array(512);
    tar.set(ascii("ustar"), 257);
    expect(await stagedName(file("game", tar))).toBe("game.tar");
  });

  it.each([
    ["a file", (sheet: File) => sheet],
    ["a file handle", (sheet: File) => ({ getFile: async () => sheet, kind: "file", name: sheet.name })],
    ["a wrapped file", (sheet: File) => ({ fileName: sheet.name, source: sheet })],
  ])("names the tracks a cue sheet is missing when it is added alone as %s", async (_case, wrap) => {
    const onCandidatesFound = vi.fn();
    const sheet = wrap(file("game.cue", cueSheet(["one.bin"], ["two.bin", "AUDIO"]))) as SourceRef;
    await expect(prepareInputAssets(sheet, { onCandidatesFound }, 0, runtime)).rejects.toThrow(
      "CUE file references missing file(s): one.bin, two.bin",
    );
    expect(onCandidatesFound.mock.calls[0]?.[0].warnings).toEqual([
      "game.cue references missing file(s): one.bin, two.bin",
    ]);
  });

  it("says so when a cue sheet lists no tracks", async () => {
    await expect(prepareInputAssets(file("game.cue", "REM empty\n"), undefined, 0, runtime)).rejects.toThrow(
      "game.cue does not list any track files",
    );
  });

  it("names an unnamed source after its role", async () => {
    const unnamed = () => new Blob(["bytes"]);
    expect(await stagedName(unnamed(), "rom")).toBe("rom.bin");
    expect(await stagedName(unnamed(), "patch")).toBe("patch.bin");
    const [asset] = await prepareInputAssets(unnamed() as SourceRef, RAW, 0, runtime);
    expect(asset?.fileName).toBe("input.bin");
  });
});

describe("the bytes a source is staged from", () => {
  it("opens a picked file handle and keeps the handle", async () => {
    const picked = file("game.sfc", "rom-bytes");
    const handle = { getFile: vi.fn(async () => picked), kind: "file", name: "game.sfc" };
    const prepared = await prepareInput(handle as never, "rom", RAW, runtime);
    expect(getPatchFileBlob(prepared)).toBe(picked);
    expect(getPatchFileHandle(prepared)).toBe(handle);
    expect(prepared.fileSize).toBe(9);
  });

  it("reads only a short prefix, and reads it once for each file", async () => {
    const source = file("game.sfc", new Uint8Array(1024 * 1024));
    const slice = vi.spyOn(source, "slice");
    const whole = vi.spyOn(source, "arrayBuffer");
    await prepareInput(source, "rom", RAW, runtime);
    const reads = slice.mock.calls.length;
    expect(reads).toBeGreaterThan(0);
    for (const [start, end] of slice.mock.calls) {
      expect(start).toBe(0);
      // An ISO 9660 signature sits 32 KiB in, so the prefix is short rather than tiny.
      expect(end).toBeLessThanOrEqual(64 * 1024);
    }
    await prepareInput(source, "rom", RAW, runtime);
    expect(slice).toHaveBeenCalledTimes(reads);
    expect(whole).not.toHaveBeenCalled();
  });

  it.each(["path", "picked file"])("keeps the engine's patch requirements on a %s", async (kind) => {
    const source = file("change.ips", "PATCH");
    if (kind === "path") Object.defineProperty(source, "filePath", { value: "/work/change.ips" });
    attachIngestPatchRequirements(source, { format: "IPS", minimumSourceSize: 512 });
    const prepared = await prepareInput(source, "patch", RAW, runtime);
    // Read them back the way staging does, by handing them to the next file.
    const next = {} as typeof prepared;
    inheritIngestPatchRequirements(prepared, next);
    expect(Object.values(next)).toEqual([{ format: "IPS", minimumSourceSize: 512 }]);
  });

  it("takes the size and name of a path-backed source from the source", async () => {
    const source = { fileName: "game.sfc", size: 4096, source: "/work/staged-1" } as unknown as SourceRef;
    const prepared = await prepareInput(source, "rom", RAW, runtime);
    expect(prepared).toMatchObject({ fileName: "game.sfc", filePath: "/work/staged-1", fileSize: 4096 });
  });
});

describe("loose disc sheets", () => {
  it("describes every track of a disc, and which one is missing", async () => {
    const onCandidatesFound = vi.fn();
    const sheet = file("Game Disc.cue", cueSheet(["one.bin"], ["two.bin", "AUDIO"], ["three.bin"]));
    const sources = [file("one.bin", "1234"), sheet, file("two.bin", "56")];
    await expect(prepareMultipleDirectInputAssets(sources, { onCandidatesFound })).rejects.toThrow(
      "CUE file references missing file(s): three.bin",
    );
    const groupId = "input-1-Game-Disc.cue-group";
    const candidate = { parentCandidateId: groupId, type: "file" };
    expect(onCandidatesFound.mock.calls).toEqual([
      [
        {
          candidates: [
            {
              ...candidate,
              fileName: "Game Disc.cue",
              id: `${groupId}-cue`,
              kind: "cue",
              patchable: false,
              selectable: false,
              size: sheet.size,
            },
            {
              ...candidate,
              fileName: "one.bin",
              id: "input-1-one.bin",
              kind: "track",
              patchable: true,
              selectable: true,
              size: 4,
            },
            {
              ...candidate,
              fileName: "two.bin",
              id: "input-1-two.bin",
              kind: "track",
              patchable: false,
              selectable: false,
              size: 2,
            },
            {
              ...candidate,
              fileName: "three.bin",
              id: "input-1-three.bin",
              kind: "track",
              patchable: true,
              reason: "Missing referenced file",
              selectable: false,
            },
            expect.objectContaining({
              cueFileName: "Game Disc.cue",
              id: groupId,
              missingReferences: ["three.bin"],
              patchable: false,
              selectable: false,
              trackFileNames: ["one.bin", "two.bin"],
            }),
          ],
          role: "input",
          sourceName: "Game Disc.cue",
          warnings: ["Game Disc.cue references missing file(s): three.bin"],
        },
      ],
    ]);
  });

  it.each([
    ["a data track", "MODE1/2352", true],
    ["only audio tracks", "AUDIO", false],
  ])("decides whether a complete disc with %s can be patched", async (_case, mode, patchable) => {
    const onCandidatesFound = vi.fn();
    const assets = await prepareMultipleDirectInputAssets(
      [file("game.cue", cueSheet(["one.bin", mode], ["two.bin", "AUDIO"])), file("one.bin"), file("two.bin")],
      { onCandidatesFound },
    );
    expect(assets?.[1]).toMatchObject({ kind: "track", patchable, trackNumber: 1 });
    expect(assets?.[2]).toMatchObject({ kind: "track", patchable: false, trackNumber: 2 });
    const { candidates, warnings } = onCandidatesFound.mock.calls[0]?.[0] ?? {};
    expect(candidates.at(-1)).toMatchObject({
      missingReferences: [],
      patchable,
      trackFileNames: ["one.bin", "two.bin"],
    });
    expect(warnings).toEqual([]);
  });

  it.each([
    ["cue", (name: string) => cueSheet([name])],
    ["gdi", (name: string) => gdiSheet(name)],
  ])("finds a %s track in another letter case and folder", async (extension, sheet) => {
    const assets = await prepareMultipleDirectInputAssets(
      [file(`GAME.${extension.toUpperCase()}`, sheet("Tracks/TRACK01.BIN")), file("track01.bin")],
      undefined,
    );
    expect(names(assets)).toEqual([`${extension}:GAME.${extension.toUpperCase()}`, "track:track01.bin"]);
    expect(assets?.[1]?.member).toBe("Tracks/TRACK01.BIN");
  });

  it("puts the sheet text on every track", async () => {
    const cue = cueSheet(["one.bin"], ["two.bin"]);
    const gdi = gdiSheet("one.bin", "two.bin");
    const assets = await prepareMultipleDirectInputAssets(
      [file("game.gdi", gdi), file("game.cue", cue), file("one.bin"), file("two.bin")],
      undefined,
    );
    expect(names(assets)).toEqual(["cue:game.cue", "track:one.bin", "track:two.bin", "gdi:game.gdi"]);
    for (const track of assets?.slice(1, 3) ?? [])
      expect(track.file.metadata).toMatchObject({ cueText: cue, gdiText: gdi });
    expect(new Set(assets?.map((asset) => asset.groupId)).size).toBe(1);
    const groupId = "input-1-game.cue-group";
    expect(assets?.map((asset) => asset.id)).toEqual([
      `${groupId}-cue`,
      "input-1-one.bin",
      "input-1-two.bin",
      `${groupId}-gdi`,
    ]);
  });

  it("names every missing track", async () => {
    await expect(
      prepareMultipleDirectInputAssets([file("game.gdi", gdiSheet("one.bin", "two.bin"))], undefined),
    ).rejects.toThrow("GDI file references missing file(s): one.bin, two.bin");
  });

  it("keeps two discs and an unrelated ROM apart", async () => {
    const assets = await prepareMultipleDirectInputAssets(
      [
        file("a.cue", cueSheet(["a.bin"])),
        file("b.gdi", gdiSheet("b.bin")),
        file("a.bin"),
        file("b.bin"),
        file("other game.sfc"),
        new Blob(["unnamed"]) as SourceRef,
      ],
      undefined,
    );
    expect(names(assets)).toEqual([
      "cue:a.cue",
      "track:a.bin",
      "gdi:b.gdi",
      "track:b.bin",
      "rom:other game.sfc",
      "rom:input-6.bin",
    ]);
    expect(assets?.map((asset) => asset.groupId)).toEqual([
      "input-0-a.cue-group",
      "input-0-a.cue-group",
      "input-1-b.gdi-group",
      "input-1-b.gdi-group",
      undefined,
      undefined,
    ]);
    expect(assets?.[2]?.id).toBe("input-1-b.gdi-group-gdi");
    expect(assets?.[1]?.file.metadata?.gdiText).toBeUndefined();
    expect(assets?.[3]?.file.metadata?.cueText).toBeUndefined();
    expect(assets?.[4]?.id).toBe("input-4-other-game.sfc");
  });

  it("does not attach a GDI that shares only some tracks, or lists none", async () => {
    const partial = await prepareMultipleDirectInputAssets(
      [
        file("game.cue", cueSheet(["one.bin"])),
        file("more.gdi", gdiSheet("one.bin", "two.bin")),
        file("one.bin"),
        file("two.bin"),
      ],
      undefined,
    );
    expect(partial?.find((asset) => asset.kind === "gdi")?.groupId).toBe("input-1-more.gdi-group");
    const empty = await prepareMultipleDirectInputAssets(
      [file("game.cue", cueSheet(["one.bin"])), file("empty.gdi", "0\n"), file("one.bin")],
      undefined,
    );
    expect(empty?.find((asset) => asset.kind === "gdi")?.groupId).toBe("input-1-empty.gdi-group");
    expect(empty?.[1]?.file.metadata?.gdiText).toBeUndefined();
  });

  it("uses the first of two files with one name and keeps the second", async () => {
    const first = file("one.bin", "first");
    const second = file("ONE.BIN", "second");
    const assets = await prepareMultipleDirectInputAssets(
      [file("game.cue", cueSheet(["one.bin"])), first, second],
      undefined,
    );
    expect(names(assets)).toEqual(["cue:game.cue", "track:one.bin", "rom:ONE.BIN"]);
    expect(assets?.slice(1).map((asset) => getPatchFileBlob(asset.file))).toEqual([first, second]);
  });

  it("leaves an NFS set that comes with other files to normal staging", async () => {
    const run = vi.fn();
    const sources = [file("hif_000000.nfs"), file("hif_000001.nfs"), file("notes.txt")];
    await expect(
      prepareMultipleDirectInputAssets(sources, undefined, { ...runtime, ingest: { run } }),
    ).resolves.toBeNull();
    expect(run).not.toHaveBeenCalled();
  });
});

describe("loose disc sheets read by the engine", () => {
  type Ingest = Parameters<typeof prepareMultipleDirectInputAssets>[2];
  const disc = () => ({
    cue: file("game.cue", cueSheet(["one.bin"], ["two.bin"])),
    one: file("one.bin", "1"),
    two: file("two.bin", "22"),
  });
  const engine = (assets: Record<string, unknown>[], extra: Record<string, unknown> = {}) => {
    const run = vi.fn(async (_request: Record<string, unknown>) => ({
      outputs: [],
      patchOutputs: [],
      result: { assets, patches: [] },
      ...extra,
    }));
    return { run, runtime: { ...runtime, ingest: { run } } as unknown as Ingest };
  };

  it("passes the run settings on and reads each file once", async () => {
    const { cue, one, two } = disc();
    const gdi = file("game.gdi", gdiSheet("one.bin", "two.bin"));
    const { run, runtime: withEngine } = engine([]);
    const onLog = vi.fn();
    const { signal } = new AbortController();
    await prepareMultipleDirectInputAssets(
      [cue, gdi, one, two],
      { logging: { level: "debug" }, onLog, signal, workers: { threads: 3 } } as never,
      withEngine,
    );
    expect(run).toHaveBeenCalledExactlyOnceWith({
      companionFiles: [cue, one, two],
      fileName: "game.gdi",
      identify: true,
      logLevel: "debug",
      onLog,
      onProgress: expect.any(Function),
      signal,
      // The GDI holds the disc's real layout, so it leads even when a CUE started the group.
      source: gdi,
      threads: 3,
    });
  });

  it("reports progress as input progress, with a label even when the engine sends none", async () => {
    const { cue, one, two } = disc();
    const { run, runtime: withEngine } = engine([]);
    const onProgress = vi.fn();
    run.mockImplementationOnce(async ({ onProgress: report }) => {
      const send = report as (event: Record<string, unknown>) => void;
      send({ label: "Hashing", message: "ignored", percent: 0, stage: "checksum" });
      send({ message: "Reading" });
      send({ percent: 50 });
      return { outputs: [], patchOutputs: [], result: { assets: [], patches: [] } };
    });
    await prepareMultipleDirectInputAssets([cue, one, two], { onProgress }, withEngine);
    expect(onProgress.mock.calls.map(([event]) => event)).toEqual([
      { label: "Hashing", message: "ignored", percent: 0, stage: "input" },
      { label: "Reading", message: "Reading", percent: null, stage: "input" },
      { label: "game.cue", percent: 50, stage: "input" },
    ]);
  });

  it("times checksums from the engine's first progress, or from the start without any", async () => {
    vi.useFakeTimers();
    try {
      const { cue, one, two } = disc();
      const { run, runtime: withEngine } = engine([]);
      const checksumTimes = async (reports: boolean) => {
        run.mockImplementationOnce(async ({ onProgress }) => {
          vi.advanceTimersByTime(1000);
          for (let index = 0; reports && index < 2; index++) {
            (onProgress as (event: object) => void)({});
            vi.advanceTimersByTime(20);
          }
          const read = { checksums: { crc32: "11111111" }, copiedInPlace: true };
          const assets = [
            { ...read, fileName: "one.bin" },
            { ...read, checksumMs: 7, fileName: "two.bin" },
          ];
          return { outputs: [], patchOutputs: [], result: { assets, patches: [] } };
        });
        const assets = await prepareMultipleDirectInputAssets([cue, one, two], undefined, withEngine);
        return assets
          ?.slice(1)
          .map((asset) => (asset.file as { _precomputedChecksumMs?: number })._precomputedChecksumMs);
      };
      expect(await checksumTimes(true)).toEqual([40, 7]);
      expect(await checksumTimes(false)).toEqual([1000, 7]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps checksums only for tracks the engine read in place", async () => {
    const { cue, one, two } = disc();
    const { runtime: withEngine } = engine([
      { checksums: { crc32: "11111111" }, copiedInPlace: true, fileName: "one.bin" },
      { checksums: { crc32: "22222222" }, copiedInPlace: false, fileName: "two.bin" },
    ]);
    const assets = await prepareMultipleDirectInputAssets([cue, one, two], undefined, withEngine);
    const checksums = assets?.map((asset) => (asset.file as { checksums?: unknown }).checksums);
    expect(checksums).toEqual([undefined, { crc32: "11111111" }, undefined]);
    // Without a verdict for the sheet, the disc format stays unknown.
    expect(assets?.every((asset) => asset.file.metadata?.format === undefined)).toBe(true);
  });

  it("does not identify a disc when one of its tracks opted out", async () => {
    const { cue, one, two } = disc();
    skipSourceIdentification(two);
    const { run, runtime: withEngine } = engine([
      { checksums: { crc32: "11111111" }, copiedInPlace: true, fileName: "one.bin" },
      { checksums: { crc32: "22222222" }, copiedInPlace: true, fileName: "two.bin" },
    ]);
    const assets = await prepareMultipleDirectInputAssets([cue, one, two], undefined, withEngine);
    expect(run.mock.calls[0]?.[0]).toMatchObject({ identify: false });
    // The first track still needs its own identification, so the shared pass must not mark it as done.
    const checksums = assets?.map((asset) => (asset.file as { checksums?: unknown }).checksums);
    expect(checksums).toEqual([undefined, undefined, { crc32: "22222222" }]);
    expect(assets?.map((asset) => shouldIdentifySource(asset.file))).toEqual([true, true, false]);
  });

  it("records the disc format without a CHD mode when the engine gives none", async () => {
    const { cue, one, two } = disc();
    const { runtime: withEngine } = engine([{ discFormat: "CD", fileName: "game.cue" }]);
    const assets = await prepareMultipleDirectInputAssets([cue, one, two], undefined, withEngine);
    for (const asset of assets ?? []) {
      expect(asset.file.metadata?.format).toBe("CD");
      expect(asset.file.metadata).not.toHaveProperty("chdCreateMode");
      expect(asset.file.metadata?.cueText).toContain("one.bin");
    }
  });

  it("releases every engine output, even when one cannot be released or reading its result fails", async () => {
    const outputs = () => [
      { dispose: vi.fn(async () => Promise.reject(new Error("busy"))) },
      { dispose: vi.fn(async () => undefined) },
    ];
    const kept = { outputs: outputs(), patchOutputs: outputs() };
    const { cue, one, two } = disc();
    await expect(
      prepareMultipleDirectInputAssets([cue, one, two], undefined, engine([], kept).runtime),
    ).resolves.toHaveLength(3);
    for (const output of [...kept.outputs, ...kept.patchOutputs]) expect(output.dispose).toHaveBeenCalledOnce();

    const broken = { outputs: outputs(), patchOutputs: outputs(), result: { assets: null } };
    await expect(
      prepareMultipleDirectInputAssets([cue, one, two], undefined, engine([], broken).runtime),
    ).rejects.toThrow();
    for (const output of [...broken.outputs, ...broken.patchOutputs]) expect(output.dispose).toHaveBeenCalledOnce();
  });
});

describe("a ROM taken out of a weave", () => {
  const chain = [{ depth: 0, fileName: "bundle.weave", kind: "archive" }];

  it("shows the weave it came from", async () => {
    const source = file("game.sfc");
    setWeaveRomProvenance(source, chain);
    const [asset] = await prepareInputAssets(source, RAW, 0, runtime);
    expect(asset?.preparation).toMatchObject({ parentCompressions: chain, sourceSize: 5, wasDecompressed: false });
  });

  it("keeps the real extraction chain when the ROM was itself compressed", async () => {
    const source = file("game.zip", bytes(0x50, 0x4b, 3, 4));
    setWeaveRomProvenance(source, chain);
    const run = vi.fn(async ({ onProgress }: { onProgress: (event: unknown) => void }) => {
      const result = { assets: [{}], patches: [] };
      // The second pass reads the extracted ROM in place.
      if (run.mock.calls.length > 1) return { outputs: [], patchOutputs: [], result };
      onProgress({ details: { extract_step: { depth: 0, source_name: "game.zip", status: "succeeded" } } });
      const output = { bytes: bytes(1, 2), fileName: "game.sfc", path: "/work/out/game.sfc", size: 2 };
      return { outputs: [output], patchOutputs: [], result };
    });
    const withEngine = { ...runtime, ingest: { run }, workerIo: {} };
    const [asset] = await prepareInputAssets(source, undefined, 0, withEngine as never);
    expect(asset?.fileName).toBe("game.sfc");
    expect(getPatchFileBytes(asset?.file as never)).toEqual(bytes(1, 2));
    expect(asset?.preparation?.parentCompressions?.map((step) => step.fileName)).toEqual(["game.zip", "game.sfc"]);
  });
});

describe("the trace log a bug report carries", () => {
  const trace = async (source: unknown) => {
    const onLog = vi.fn();
    await prepareInput(source as SourceRef, "rom", { ...RAW, logging: { level: "trace" }, onLog }, runtime).catch(
      () => undefined,
    );
    return onLog.mock.calls.map(([record]) => record);
  };
  const picked = file("game.sfc", "1234");

  it.each([
    ["a file", picked, { fileName: "game.sfc", kind: "file", path: "", size: 4 }],
    ["unnamed data", new Blob(["123"]), { fileName: "rom.bin", kind: "blob", path: "", size: 3 }],
    [
      "a file handle",
      { getFile: async () => picked, kind: "file", name: "game.sfc" },
      { fileName: "game.sfc", kind: "file-handle", path: "", size: undefined },
    ],
    [
      "a path",
      "/work/game.sfc",
      { fileName: "game.sfc", kind: "path-string", path: "/work/game.sfc", size: undefined },
    ],
    [
      "a named source",
      { fileName: "game.sfc", size: 9, source: "/work/staged" },
      { fileName: "game.sfc", kind: "object", path: "/work/staged", size: 9 },
    ],
    ["bytes", bytes(1, 2), { fileName: "rom.bin", kind: "uint8array", path: "", size: undefined }],
    ["a buffer", new ArrayBuffer(2), { fileName: "rom.bin", kind: "arraybuffer", path: "", size: undefined }],
  ])("says what %s was", async (_case, source, summary) => {
    const [first] = await trace(source);
    expect(first).toMatchObject({
      details: { source: summary },
      level: "trace",
      namespace: "workflow:input-preparation",
    });
  });

  it.each([
    ["game.sfc", GZIP, "archive-magic-without-extension"],
    ["game.cue", "", "cue-input"],
  ])("says why %s was refused", async (name, contents, reason) => {
    const reasons = (await trace(file(name, contents))).map((record) => record.details.reason).filter(Boolean);
    expect(reasons).toEqual([reason, "no-path-backed-source"]);
  });
});

describe("prepareInputFile", () => {
  it("works without a runtime, and numbers ids by source", async () => {
    const result = await prepareInputFile(file("game.sfc"), "rom", RAW);
    expect(result).toMatchObject({ parentCompressions: [], sourceSize: 5, wasDecompressed: false });
    const [asset] = await prepareInputAssets(file("game.sfc"), RAW, 7, runtime);
    expect(asset?.id).toBe("input-7-game.sfc");
  });
});

// A server download is a File that also names the OPFS copy holding its bytes.
describe("a picked file that carries a file path", () => {
  const serverFile = (name: string, contents = "bytes") =>
    Object.defineProperty(file(name, contents), "filePath", { value: `/work/remote-fetch/${name}.bin` });

  it("builds a lazy patch file that stays backed by the File", async () => {
    const source = serverFile("hack.zip");
    const read = vi.spyOn(source, "slice");
    const patchFile = await createLazyPatchFile(source, "archive.bin");

    expect(read).not.toHaveBeenCalled();

    expect(patchFile.fileName).toBe("hack.zip");
    expect(patchFile.fileSize).toBe(5);
    expect(getPatchFileBlob(patchFile)).toBe(source);
  });

  it("groups a disc sheet with the tracks picked alongside it", async () => {
    const cue = serverFile("Game.cue", cueSheet(["Game.bin"]));
    const assets = await prepareMultipleDirectInputAssets([cue, serverFile("Game.bin")], undefined, runtime);

    expect(names(assets)).toEqual(["cue:Game.cue", "track:Game.bin"]);
  });

  it("treats a cue sheet picked alone like one from this device", async () => {
    const cue = serverFile("Game.cue", cueSheet(["Game.bin"]));

    await expect(prepareInputAssets(cue, undefined, 0, runtime)).rejects.toThrow(
      "CUE file references missing file(s): Game.bin",
    );
  });
});
