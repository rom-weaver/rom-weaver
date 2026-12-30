import { beforeEach, describe, expect, it, vi } from "vitest";

const ingest = vi.fn();
const dispose = vi.fn();
const stageSource = vi.fn();
const stageSources = vi.fn();
const loadIdentifyPackSelection = vi.fn();
const loadIdentifyHackLinks = vi.fn(async (): Promise<unknown> => undefined);
const loadIdentifyTitleIndex = vi.fn();
const mapIdentifyTitleSearchMatches = vi.fn();
const searchIdentifySerials = vi.fn(async (): Promise<unknown[]> => []);
const invokeRomWeaverIdentifyHashWorker = vi.fn();
const invokeRomWeaverIdentifyTitlesWorker = vi.fn();

vi.mock("../../src/platform/browser/workflow-runtime.ts", () => ({
  browserRuntime: {
    ingest: { run: ingest },
    workerIo: { stageSource, stageSources },
  },
}));

class IdentifyDataUnavailableError extends Error {}

vi.mock("../../src/platform/browser/identify-packs.ts", () => ({
  IdentifyDataUnavailableError,
  loadIdentifyHackLinks,
  loadIdentifyPackSelection,
  loadIdentifyTitleIndex,
  mapIdentifyTitleSearchMatches,
  searchIdentifySerials,
}));

vi.mock("../../src/lib/runtime/wasm-command-runtime.ts", () => ({
  invokeRomWeaverIdentifyHashWorker,
  invokeRomWeaverIdentifyTitlesWorker,
}));

const { identifyChecks, identifyRom, identifyTitles } = await import("../../src/platform/browser/browser-api.ts");

const match = (name: string) => ({
  algorithm: "crc32",
  database: "nintendo-game-boy-advance.pack",
  name,
  platform: "Nintendo Game Boy Advance",
  variant: "raw",
});

const archiveAssets = () => [
  {
    checksums: { crc32: "11111111" },
    checksumVariants: [],
    copiedInPlace: false,
    fileName: "unknown.gba",
    identification: { matches: [], status: "unknown" },
    memberPath: "Games/unknown.gba",
    path: "/work/operations/x/Games/unknown.gba",
  },
  {
    checksums: { crc32: "22222222" },
    checksumVariants: [],
    copiedInPlace: false,
    fileName: "known.gba",
    identification: { matches: [match("Known Game (USA)")], status: "matched" },
    memberPath: "Games/known.gba",
    path: "/work/operations/x/Games/known.gba",
    platform: "Nintendo Game Boy Advance",
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  dispose.mockResolvedValue(undefined);
});

describe("identifyRom", () => {
  it("reports one candidate per archive member instead of picking a winner", async () => {
    ingest.mockResolvedValue({ outputs: [{ dispose }], patchOutputs: [], result: { assets: archiveAssets() } });

    const result = await identifyRom(new Blob(["archive"]), "games.zip");

    expect(result.archiveName).toBe("games.zip");
    expect(result.input).toBe("games.zip");
    expect(result.candidates.map((candidate) => candidate.path)).toEqual(["Games/unknown.gba", "Games/known.gba"]);
    expect(result.candidates[0]?.status).toBe("unknown");
    expect(result.candidates[1]?.status).toBe("matched");
    expect(result.candidates[1]?.matches).toEqual([match("Known Game (USA)")]);
    // One matched member plus one unmatched member is not "ambiguous": each is reported on its own.
    expect(result.status).toBe("matched");
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("reports a single bare ROM without an archive name", async () => {
    ingest.mockResolvedValue({
      outputs: [],
      patchOutputs: [],
      result: {
        assets: [
          {
            checksums: { crc32: "22222222" },
            checksumVariants: [],
            copiedInPlace: true,
            fileName: "known.gba",
            identification: { matches: [match("Known Game (USA)")], status: "matched" },
            path: "/work/staged/known.gba",
            platform: "Nintendo Game Boy Advance",
          },
        ],
      },
    });

    const result = await identifyRom(new Blob(["rom"]), "known.gba");

    expect(result.archiveName).toBeUndefined();
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.path).toBe("known.gba");
    expect(result.candidates[0]?.detectedPlatform).toBe("Nintendo Game Boy Advance");
    expect(result.status).toBe("matched");
  });

  it("does not expose disc sheets as checksum-less ROM candidates", async () => {
    const identification = { matches: [match("Disc Game")], status: "matched" };
    ingest.mockResolvedValue({
      outputs: [],
      patchOutputs: [],
      result: {
        assets: [
          {
            checksumVariants: [],
            checksums: {},
            copiedInPlace: false,
            fileName: "disc.cue",
            identification,
            kind: "cue",
            memberPath: "Disc/disc.cue",
            path: "/work/disc.cue",
          },
          {
            checksumVariants: [{ algorithm: "crc32", value: "12345678" }],
            checksums: { crc32: "12345678" },
            copiedInPlace: false,
            fileName: "track01.bin",
            identification,
            kind: "track",
            memberPath: "Disc/track01.bin",
            path: "/work/track01.bin",
          },
        ],
      },
    });

    const result = await identifyRom(new Blob(["archive"]), "disc.zip");

    expect(result.archiveName).toBe("disc.zip");
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      checksums: { crc32: "12345678" },
      checksumVariants: [{ algorithm: "crc32", value: "12345678" }],
      path: "Disc/track01.bin",
      status: "matched",
    });
  });

  it("reports ambiguous when a member resolves to several records", async () => {
    ingest.mockResolvedValue({
      outputs: [],
      patchOutputs: [],
      result: {
        assets: [
          {
            checksums: { crc32: "33333333" },
            checksumVariants: [],
            copiedInPlace: true,
            fileName: "twin.gba",
            identification: {
              matches: [match("Twin Game (USA)"), match("Twin Game (Europe)")],
              status: "ambiguous",
            },
            path: "/work/staged/twin.gba",
          },
        ],
      },
    });

    const result = await identifyRom(new Blob(["rom"]), "twin.gba");

    expect(result.status).toBe("ambiguous");
    expect(result.candidates[0]?.matches).toHaveLength(2);
  });

  it("reports unavailable, not unknown, when the identify packs never loaded", async () => {
    ingest.mockResolvedValue({
      identifyUnavailable: "ROM identify index request failed with HTTP 503",
      outputs: [],
      patchOutputs: [],
      result: {
        assets: [
          {
            checksums: { crc32: "22222222" },
            checksumVariants: [],
            copiedInPlace: true,
            fileName: "known.gba",
            path: "/work/staged/known.gba",
          },
        ],
      },
    });

    const result = await identifyRom(new Blob(["rom"]), "known.gba");

    expect(result.status).toBe("unavailable");
    expect(result.unavailableReason).toBe("ROM identify index request failed with HTTP 503");
    expect(result.candidates[0]?.status).toBe("unavailable");
    expect(result.candidates[0]?.checksums).toEqual({ crc32: "22222222" });
  });

  it("reports a matched asset as the answer while an unknown sibling is unavailable", async () => {
    ingest.mockResolvedValue({
      identifyUnavailable: "Optional ROM identify pack is not available offline: Zeebo",
      outputs: [],
      patchOutputs: [],
      result: {
        assets: [
          {
            checksums: { crc32: "11111111" },
            checksumVariants: [],
            copiedInPlace: true,
            fileName: "known.gba",
            identification: { matches: [match("Known Game (USA)")], status: "matched" },
            path: "/work/staged/known.gba",
          },
          {
            checksums: { crc32: "22222222" },
            checksumVariants: [],
            copiedInPlace: true,
            fileName: "mystery.gba",
            path: "/work/staged/mystery.gba",
          },
        ],
      },
    });

    const result = await identifyRom(new Blob(["rom"]), "pair.zip");

    expect(result.candidates.map((entry) => entry.status)).toEqual(["matched", "unavailable"]);
    expect(result.candidates[0]?.matches).toEqual([match("Known Game (USA)")]);
    expect(result.candidates[1]?.matches).toEqual([]);
    expect(result.status).toBe("matched");
  });

  it("reports an input with no ROM asset as unavailable when identify data was unavailable", async () => {
    ingest.mockResolvedValue({
      identifyUnavailable: "Optional ROM identify pack is not available offline: Zeebo",
      outputs: [],
      patchOutputs: [],
      result: { assets: [] },
    });

    const result = await identifyRom(new Blob(["rom"]), "empty.zip");

    expect(result.candidates).toEqual([]);
    expect(result.status).toBe("unavailable");
  });
});

describe("identifyChecks", () => {
  it("does not load hack links for a caller that shows none", async () => {
    loadIdentifyHackLinks.mockClear();
    loadIdentifyPackSelection.mockResolvedValue({ packs: [{ blob: new Blob(["p"]), fileName: "1.pack" }] });
    stageSources.mockResolvedValueOnce([{ cleanup: vi.fn().mockResolvedValue(undefined), filePath: "/db/1.pack" }]);
    invokeRomWeaverIdentifyHashWorker.mockResolvedValue({ matches: [match("Known Game (USA)")], status: "matched" });

    await identifyChecks({ checksums: { crc32: "deadbeef" } });

    expect(loadIdentifyHackLinks).not.toHaveBeenCalled();
  });

  it("answers without hack links when their download stalls", async () => {
    vi.useFakeTimers();
    try {
      loadIdentifyPackSelection.mockResolvedValue({ packs: [{ blob: new Blob(["p"]), fileName: "1.pack" }] });
      loadIdentifyHackLinks.mockReturnValueOnce(new Promise(() => undefined));
      stageSources.mockResolvedValueOnce([{ cleanup: vi.fn().mockResolvedValue(undefined), filePath: "/db/1.pack" }]);
      invokeRomWeaverIdentifyHashWorker.mockResolvedValue({ matches: [match("Known Game (USA)")], status: "matched" });

      const lookup = identifyChecks({ checksums: { crc32: "deadbeef" } }, { includeHackLinks: true });
      await vi.advanceTimersByTimeAsync(5000);

      await expect(lookup).resolves.toMatchObject({ status: "matched" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("hands the staged hack links to the command apart from the database packs", async () => {
    const cleanup = vi.fn().mockResolvedValue(undefined);
    loadIdentifyPackSelection.mockResolvedValue({ packs: [{ blob: new Blob(["p"]), fileName: "1.pack" }] });
    loadIdentifyHackLinks.mockResolvedValueOnce({ blob: new Blob(["{}"]), fileName: "rom-hack-links.json" });
    stageSources
      .mockResolvedValueOnce([{ cleanup, filePath: "/db/1.pack" }])
      .mockResolvedValueOnce([{ cleanup, filePath: "/db/rom-hack-links.json" }]);
    invokeRomWeaverIdentifyHashWorker.mockResolvedValue({ matches: [match("Known Game (USA)")], status: "matched" });

    await identifyChecks({ checksums: { crc32: "deadbeef" } }, { includeHackLinks: true });

    expect(invokeRomWeaverIdentifyHashWorker.mock.calls[0]?.[0]).toMatchObject({
      databasePaths: ["/db/1.pack"],
      hackLinksPath: "/db/rom-hack-links.json",
      knownInputPaths: ["/db/1.pack", "/db/rom-hack-links.json"],
    });
    expect(cleanup).toHaveBeenCalledTimes(2);
  });

  it("hands the checksums to the pack selection and stages only what it returns", async () => {
    loadIdentifyPackSelection.mockResolvedValue({
      packs: [{ blob: new Blob(["pack"]), fileName: "sony-playstation.pack", platform: "Sony PlayStation" }],
    });
    stageSources.mockResolvedValue([{ cleanup: vi.fn().mockResolvedValue(undefined), filePath: "/db/1.pack" }]);
    invokeRomWeaverIdentifyHashWorker.mockResolvedValue({
      checksumVariants: [],
      checksums: { crc32: "deadbeef" },
      input: "deadbeef",
      matches: [match("Known Game (USA)")],
      status: "matched",
    });

    const result = await identifyChecks({ checksums: { crc32: "deadbeef" } });

    expect(loadIdentifyPackSelection).toHaveBeenCalledWith({ checksums: { crc32: "deadbeef" } }, expect.any(Function));
    expect(result.status).toBe("matched");
  });

  it("reports unknown, not unavailable, when the router claims no pack", async () => {
    loadIdentifyPackSelection.mockResolvedValue({ packs: [] });

    const result = await identifyChecks({ checksums: { crc32: "deadbeef" } });

    expect(result.status).toBe("unknown");
    expect(result.candidates[0]?.status).toBe("unknown");
    expect(result.input).toBe("deadbeef");
    expect(stageSources).not.toHaveBeenCalled();
    expect(invokeRomWeaverIdentifyHashWorker).not.toHaveBeenCalled();
  });

  it("reports unavailable when the identify database could not load", async () => {
    loadIdentifyPackSelection.mockRejectedValue(new IdentifyDataUnavailableError("ROM identify index request failed"));

    const result = await identifyChecks({ checksums: { crc32: "deadbeef" } });

    expect(result.status).toBe("unavailable");
    expect(result.unavailableReason).toBe("ROM identify index request failed");
  });

  it("returns a match found in a default pack while an optional pack is unavailable offline", async () => {
    loadIdentifyPackSelection.mockResolvedValue({
      packs: [{ blob: new Blob(["pack"]), fileName: "sony-playstation.pack", platform: "Sony PlayStation" }],
      unavailableReason: "Optional ROM identify pack is not available offline: Zeebo",
    });
    stageSources.mockResolvedValue([{ cleanup: vi.fn().mockResolvedValue(undefined), filePath: "/db/1.pack" }]);
    invokeRomWeaverIdentifyHashWorker.mockResolvedValue({
      checksumVariants: [],
      checksums: { crc32: "deadbeef" },
      input: "deadbeef",
      matches: [match("Known Game (USA)")],
      status: "matched",
    });

    const result = await identifyChecks({ checksums: { crc32: "deadbeef" } });

    expect(result.status).toBe("matched");
    expect(result.unavailableReason).toBeUndefined();
    expect(result.candidates[0]?.matches).toEqual([match("Known Game (USA)")]);
  });

  it("reports unavailable naming the skipped optional pack when no loaded pack matches", async () => {
    loadIdentifyPackSelection.mockResolvedValue({
      packs: [{ blob: new Blob(["pack"]), fileName: "sony-playstation.pack", platform: "Sony PlayStation" }],
      unavailableReason: "Optional ROM identify packs are not available offline: Zeebo, Sega SG-1000",
    });
    stageSources.mockResolvedValue([{ cleanup: vi.fn().mockResolvedValue(undefined), filePath: "/db/1.pack" }]);
    invokeRomWeaverIdentifyHashWorker.mockResolvedValue({
      checksumVariants: [],
      checksums: { crc32: "deadbeef" },
      input: "deadbeef",
      matches: [],
      status: "unknown",
    });

    const result = await identifyChecks({ checksums: { crc32: "deadbeef" } });

    expect(result.status).toBe("unavailable");
    expect(result.candidates[0]?.status).toBe("unavailable");
    expect(result.unavailableReason).toMatch(/not available offline:.*Zeebo.*Sega SG-1000/u);
  });

  it("reports unknown when all selected packs loaded and nothing matched", async () => {
    loadIdentifyPackSelection.mockResolvedValue({
      packs: [{ blob: new Blob(["pack"]), fileName: "sony-playstation.pack", platform: "Sony PlayStation" }],
    });
    stageSources.mockResolvedValue([{ cleanup: vi.fn().mockResolvedValue(undefined), filePath: "/db/1.pack" }]);
    invokeRomWeaverIdentifyHashWorker.mockResolvedValue({
      checksumVariants: [],
      checksums: { crc32: "deadbeef" },
      input: "deadbeef",
      matches: [],
      status: "unknown",
    });

    const result = await identifyChecks({ checksums: { crc32: "deadbeef" } });

    expect(result.status).toBe("unknown");
    expect(result.candidates[0]?.status).toBe("unknown");
    expect(result.unavailableReason).toBeUndefined();
  });

  it("reports unavailable on HTTP 404 or checksum mismatch for an optional pack", async () => {
    loadIdentifyPackSelection.mockRejectedValueOnce(
      new IdentifyDataUnavailableError("ROM identify database request failed with HTTP 404"),
    );

    const httpResult = await identifyChecks({ checksums: { crc32: "deadbeef" } });
    expect(httpResult.status).toBe("unavailable");
    expect(httpResult.unavailableReason).toMatch(/HTTP 404/u);

    loadIdentifyPackSelection.mockRejectedValueOnce(
      new IdentifyDataUnavailableError("ROM identify database checksum is invalid: mobile-zeebo.pack"),
    );

    const checksumResult = await identifyChecks({ checksums: { crc32: "deadbeef" } });
    expect(checksumResult.status).toBe("unavailable");
    expect(checksumResult.unavailableReason).toMatch(/checksum is invalid/u);
  });
});

describe("identifyTitles", () => {
  it("stages the validated raw index, dispatches the WASM search, and cleans it up", async () => {
    const cleanup = vi.fn().mockResolvedValue(undefined);
    loadIdentifyTitleIndex.mockResolvedValue({ blob: new Blob(["index"]), fileName: "title-index.json" });
    stageSource.mockResolvedValue({ cleanup, filePath: "/db/title-index.json" });
    invokeRomWeaverIdentifyTitlesWorker.mockResolvedValue({
      matches: [{ name: "Sonic the Hedgehog", score: 0, slugs: ["sega-mega-drive-genesis"] }],
    });
    mapIdentifyTitleSearchMatches.mockResolvedValue([
      { name: "Sonic the Hedgehog", platform: "Sega Mega Drive", slug: "sega-mega-drive-genesis" },
    ]);

    await expect(identifyTitles(" sonic ", { limit: Infinity })).resolves.toEqual({
      status: "ok",
      titles: [{ name: "Sonic the Hedgehog", platform: "Sega Mega Drive", slug: "sega-mega-drive-genesis" }],
    });
    expect(stageSource).toHaveBeenCalledWith(
      expect.objectContaining({ fallbackFileName: "title-index.json", scope: "checksum" }),
    );
    expect(invokeRomWeaverIdentifyTitlesWorker).toHaveBeenCalledWith(
      expect.objectContaining({
        knownInputPaths: ["/db/title-index.json"],
        limit: Infinity,
        name: "sonic",
        titleIndexPath: "/db/title-index.json",
      }),
      undefined,
    );
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("cleans up after a WASM failure", async () => {
    const cleanup = vi.fn().mockResolvedValue(undefined);
    loadIdentifyTitleIndex.mockResolvedValue({ blob: new Blob(["index"]), fileName: "title-index.json" });
    stageSource.mockResolvedValue({ cleanup, filePath: "/db/title-index.json" });
    invokeRomWeaverIdentifyTitlesWorker.mockRejectedValue(new Error("bad index"));

    await expect(identifyTitles("sonic")).rejects.toThrow("bad index");
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("lists a game ID's releases before the names and drops the repeated row", async () => {
    loadIdentifyTitleIndex.mockResolvedValue({ blob: new Blob(["index"]), fileName: "title-index.json" });
    stageSource.mockResolvedValue({ cleanup: vi.fn().mockResolvedValue(undefined), filePath: "/db/title-index.json" });
    invokeRomWeaverIdentifyTitlesWorker.mockResolvedValue({ matches: [] });
    const byName = [
      { name: "Metal Gear Solid", platform: "Sony PlayStation", slug: "sony-playstation" },
      { name: "Metal Gear", platform: "MSX", slug: "msx" },
    ];
    const byId = { ...byName[0], releases: ["Metal Gear Solid (USA) (Disc 1)"], serial: "SLUS-00594" };
    mapIdentifyTitleSearchMatches.mockResolvedValue(byName);
    searchIdentifySerials.mockResolvedValueOnce([byId]);

    await expect(identifyTitles("SLUS-00594")).resolves.toEqual({ status: "ok", titles: [byId, byName[1]] });
  });

  it("does not report no match when the game ID index could not load", async () => {
    loadIdentifyTitleIndex.mockResolvedValue({ blob: new Blob(["index"]), fileName: "title-index.json" });
    stageSource.mockResolvedValue({ cleanup: vi.fn().mockResolvedValue(undefined), filePath: "/db/title-index.json" });
    invokeRomWeaverIdentifyTitlesWorker.mockResolvedValue({ matches: [] });
    mapIdentifyTitleSearchMatches.mockResolvedValue([]);
    searchIdentifySerials.mockRejectedValueOnce(new IdentifyDataUnavailableError("game ID index is invalid"));

    await expect(identifyTitles("SLUS-00594")).resolves.toEqual({
      status: "unavailable",
      titles: [],
      unavailableReason: "game ID index is invalid",
    });
  });

  it("reports a title-index load failure as unavailable", async () => {
    loadIdentifyTitleIndex.mockRejectedValue(new IdentifyDataUnavailableError("title index checksum is invalid"));

    await expect(identifyTitles("sonic")).resolves.toEqual({
      status: "unavailable",
      titles: [],
      unavailableReason: "title index checksum is invalid",
    });
    expect(stageSource).not.toHaveBeenCalled();
  });
});
