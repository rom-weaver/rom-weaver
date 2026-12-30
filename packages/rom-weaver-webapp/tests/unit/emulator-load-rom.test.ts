import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { buildPbp, buildPbpDiscBytes } from "../wasm/pbp-fixture.mjs";
import { testOriginal } from "../../src/public/react/test-original.ts";
import { DISC_ID_ALGORITHM } from "../../src/lib/disc-id.ts";
import type { WorkflowProgress } from "../../src/platform/browser/browser-api.ts";
import {
  loadEmulatorRom,
  pickEmulatorRomOutput,
  renameRomToOutput,
} from "../../src/public/react/components/emulator-load-rom.ts";
import { getEmulatorJsCore } from "../../src/public/react/components/emulatorjs.ts";

const workflowMocks = vi.hoisted(() => ({
  getIngestOutputBlob: vi.fn(async (_output: { fileName: string }) => new Blob(["game"])),
  getIngestOutputFile: vi.fn(async (_output: { fileName: string }) => new Blob(["stored game"])),
  ingestRom: vi.fn(),
  outputDispose: vi.fn(async () => undefined),
  probeRom: vi.fn(),
  checksumSetInput: vi.fn(),
  checksumGetInput: vi.fn(),
  checksumDispose: vi.fn(async () => undefined),
  checksumOptions: vi.fn(),
  checksumOn: vi.fn(),
  prepareEmulatorDisc: vi.fn(),
  prepareEmulatorPbp: vi.fn(),
  readIngestOutputRange: vi.fn(async (_output: unknown, _offset: number, _length: number) => new Uint8Array(0)),
}));

const resolveSaveId = vi.hoisted(() => vi.fn());
vi.mock("../../src/public/react/components/emulator-save-id.ts", () => ({ resolveEmulatorSaveId: resolveSaveId }));

vi.mock("../../src/platform/browser/browser-api.ts", () => ({
  ChecksumWorkflow: class {
    constructor(options: unknown) {
      workflowMocks.checksumOptions(options);
    }
    on = workflowMocks.checksumOn;
    setInput = workflowMocks.checksumSetInput;
    getInput = workflowMocks.checksumGetInput;
    dispose = workflowMocks.checksumDispose;
  },
  getIngestOutputBlob: workflowMocks.getIngestOutputBlob,
  getIngestOutputFile: workflowMocks.getIngestOutputFile,
  ingestRom: workflowMocks.ingestRom,
  probeRom: workflowMocks.probeRom,
  prepareEmulatorDisc: workflowMocks.prepareEmulatorDisc,
  prepareEmulatorPbp: workflowMocks.prepareEmulatorPbp,
  readIngestOutputRange: workflowMocks.readIngestOutputRange,
}));

type ArchiveOutput = Parameters<typeof pickEmulatorRomOutput>[0][number];

const output = (fileName: string): ArchiveOutput => ({ fileName }) as ArchiveOutput;

beforeEach(() => {
  resolveSaveId.mockReset().mockImplementation(async (sharedId: string) => sharedId);
  workflowMocks.getIngestOutputBlob.mockClear();
  workflowMocks.getIngestOutputFile.mockClear();
  workflowMocks.ingestRom.mockReset();
  workflowMocks.outputDispose.mockClear();
  workflowMocks.probeRom.mockReset();
  workflowMocks.checksumSetInput.mockReset();
  workflowMocks.checksumGetInput.mockReset();
  workflowMocks.checksumGetInput.mockReturnValue({ files: [{ checksums: { sha1: "f".repeat(40) } }] });
  workflowMocks.checksumDispose.mockClear();
  workflowMocks.checksumOptions.mockClear();
  workflowMocks.checksumOn.mockClear();
  workflowMocks.prepareEmulatorDisc.mockReset();
  workflowMocks.prepareEmulatorPbp.mockReset();
  workflowMocks.readIngestOutputRange.mockReset();
  workflowMocks.ingestRom.mockImplementation(async (_blob, _fileName, options) => {
    options.onProgress?.({
      id: "extract",
      label: "Extracting games.zip...",
      percent: 42,
      role: "input",
      sequence: 1,
      stage: "decompress",
      workflow: "apply",
    } satisfies WorkflowProgress);
    return {
      outputs: [
        {
          checksums: { sha1: "a".repeat(40) },
          dispose: workflowMocks.outputDispose,
          fileName: "game.nes",
        },
      ],
      result: { assets: [{ copiedInPlace: false }] },
    };
  });
});

it("forwards archive extraction progress and releases the workflow", async () => {
  const onProgress = vi.fn();
  const abortController = new AbortController();

  const loaded = await loadEmulatorRom(new Blob(["archive"]), "games.zip", {
    onProgress,
    signal: abortController.signal,
  });

  expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({ label: "Extracting games.zip...", percent: 42 }));
  expect(workflowMocks.ingestRom).toHaveBeenCalledWith(
    expect.any(Blob),
    "games.zip",
    expect.objectContaining({ signal: abortController.signal }),
  );
  expect(loaded.fileName).toBe("game.nes");
  expect(loaded.checksum).toBe("a".repeat(40));
  // The player reads the stored member, so its output stays until the game is released.
  expect(workflowMocks.getIngestOutputFile).toHaveBeenCalledOnce();
  expect(workflowMocks.getIngestOutputBlob).not.toHaveBeenCalled();
  expect(await loaded.blob.text()).toBe("stored game");
  expect(workflowMocks.outputDispose).not.toHaveBeenCalled();
  await loaded.release?.();
  await loaded.release?.();
  expect(workflowMocks.outputDispose).toHaveBeenCalledOnce();
});

it("releases the stored member when the load fails after extraction", async () => {
  workflowMocks.getIngestOutputFile.mockRejectedValueOnce(new Error("snapshot failed"));
  await expect(loadEmulatorRom(new Blob(["archive"]), "games.zip")).rejects.toThrow("snapshot failed");
  expect(workflowMocks.outputDispose).toHaveBeenCalledOnce();
});

it("hashes a plain cartridge ROM directly without calling ingestRom", async () => {
  const blob = new Blob(["game"]);
  const digest = await crypto.subtle.digest("SHA-1", await blob.arrayBuffer());
  const expected = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");

  await expect(loadEmulatorRom(blob, "game.nes")).resolves.toEqual({
    blob,
    checksum: expected,
    fileName: "game.nes",
    platform: "Nintendo Entertainment System",
  });
  expect(workflowMocks.ingestRom).not.toHaveBeenCalled();
});

it.each([
  ["game.a26", "Atari 2600", "atari2600"],
  ["game.a78", "Atari 7800", "atari7800"],
  ["game.fds", "Nintendo Famicom Disk System", "nes"],
  ["game.gb", "Nintendo Game Boy", "gb"],
  ["game.gba", "Nintendo Game Boy Advance", "gba"],
  ["game.gbc", "Nintendo Game Boy Color", "gb"],
  ["game.gg", "Sega Game Gear", "segaGG"],
  ["game.lnx", "Atari Lynx", "lynx"],
  ["game.md", "Sega Mega Drive _ Genesis", "segaMD"],
  ["game.n64", "Nintendo 64", "n64"],
  ["game.nds", "Nintendo DS", "nds"],
  ["game.nes", "Nintendo Entertainment System", "nes"],
  ["game.ngc", "Neo Geo Pocket Color", "ngp"],
  ["game.ngp", "Neo Geo Pocket", "ngp"],
  ["game.pce", "TurboGrafx-16_PC Engine", "pce"],
  ["game.sfc", "Nintendo Super Nintendo Entertainment System", "snes"],
  ["game.sms", "Sega Master System", "segaMS"],
  ["game.vb", "Nintendo Virtual Boy", "vb"],
  ["game.ws", "WonderSwan", "ws"],
  ["game.wsc", "WonderSwan Color", "ws"],
])("names the system of %s without ingest and keeps its core", async (fileName, platform, core) => {
  const loaded = await loadEmulatorRom(new Blob(["game"]), fileName);
  expect(loaded.platform).toBe(platform);
  expect(getEmulatorJsCore(loaded.platform, loaded.fileName)).toBe(core);
  expect(workflowMocks.ingestRom).not.toHaveBeenCalled();
});

describe("Sega 32X cartridge detection", () => {
  const consoleHeader = (name: string) => {
    const bytes = new Uint8Array(0x200);
    bytes.set(new TextEncoder().encode(name), 0x100);
    return bytes;
  };

  it.each(["game.md", "game.gen"])("routes a 32X ROM named %s to the 32X core", async (fileName) => {
    const loaded = await loadEmulatorRom(new Blob([consoleHeader("SEGA 32X")]), fileName);

    expect(loaded.platform).toBe("Sega 32X");
    expect(getEmulatorJsCore(loaded.platform, loaded.fileName)).toBe("sega32x");
  });

  it("routes an ingested 32X ROM named .bin to the 32X core", async () => {
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [],
      result: {
        assets: [
          {
            checksums: { sha1: "b".repeat(40) },
            copiedInPlace: true,
            platform: "Sega Mega Drive _ Genesis",
          },
        ],
      },
    });

    const loaded = await loadEmulatorRom(new Blob([consoleHeader("SEGA 32X")]), "game.bin");

    expect(loaded.platform).toBe("Sega 32X");
    expect(getEmulatorJsCore(loaded.platform, loaded.fileName)).toBe("sega32x");
  });

  it("keeps a Mega Drive ROM named .md on the Mega Drive core", async () => {
    const loaded = await loadEmulatorRom(new Blob([consoleHeader("SEGA GENESIS")]), "game.md");

    expect(loaded.platform).toBe("Sega Mega Drive _ Genesis");
    expect(getEmulatorJsCore(loaded.platform, loaded.fileName)).toBe("segaMD");
  });
});

it("keeps the detected platform for a bare disc image", async () => {
  workflowMocks.ingestRom.mockResolvedValueOnce({
    outputs: [],
    result: {
      assets: [
        {
          checksums: { sha1: "b".repeat(40) },
          copiedInPlace: true,
          platform: "Sony Playstation Portable",
        },
      ],
    },
  });

  await expect(loadEmulatorRom(new Blob(["game"]), "game.iso")).resolves.toMatchObject({
    platform: "Sony Playstation Portable",
  });
});

describe("CHD disc images", () => {
  it("hands the CHD to the emulator unextracted with the header's payload SHA-1", async () => {
    workflowMocks.probeRom.mockImplementation(async (_blob, _fileName, options) => {
      options.onProgress?.({ label: "Reading game.chd...", percent: 10, stage: "input" });
      return { chd: { rawSha1: "C".repeat(40), sha1: "d".repeat(40) }, entries: [], platform: "Sony PlayStation" };
    });
    const onProgress = vi.fn();
    const blob = new Blob(["chd"]);

    await expect(loadEmulatorRom(blob, "Game.CHD", { onProgress })).resolves.toEqual({
      blob,
      checksum: "c".repeat(40),
      fileName: "Game.CHD",
      platform: "Sony PlayStation",
    });
    expect(workflowMocks.ingestRom).not.toHaveBeenCalled();
    expect(onProgress).toHaveBeenCalledWith(
      expect.objectContaining({ label: "Reading game.chd...", percent: 10, stage: "input" }),
    );
  });

  it("falls back to the header's combined SHA-1", async () => {
    workflowMocks.probeRom.mockResolvedValueOnce({
      chd: { sha1: "d".repeat(40) },
      entries: [],
      platform: "Sony PlayStation",
    });

    await expect(loadEmulatorRom(new Blob(["chd"]), "game.chd")).resolves.toMatchObject({
      checksum: "d".repeat(40),
    });
  });

  it("extracts a CHD whose core cannot read one", async () => {
    workflowMocks.probeRom.mockResolvedValueOnce({
      chd: { rawSha1: "c".repeat(40) },
      entries: [],
      platform: "Sony Playstation Portable",
    });

    await expect(loadEmulatorRom(new Blob(["chd"]), "game.chd")).resolves.toMatchObject({ fileName: "game.nes" });
    expect(workflowMocks.ingestRom).toHaveBeenCalled();
  });

  it("extracts a Saturn CHD because yabause cannot read one", async () => {
    workflowMocks.probeRom.mockResolvedValueOnce({
      chd: { rawSha1: "c".repeat(40) },
      entries: [],
      platform: "Sega Saturn",
    });

    await loadEmulatorRom(new Blob(["chd"]), "game.chd");
    expect(workflowMocks.ingestRom).toHaveBeenCalled();
  });

  const extractDisc = (cueSheet: string, platform = "Sega Saturn") => {
    workflowMocks.probeRom.mockResolvedValueOnce({
      chd: { rawSha1: "c".repeat(40) },
      entries: [],
      platform,
    });
    const disc = { checksums: { sha1: "e".repeat(40) }, dispose: workflowMocks.outputDispose };
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [
        { ...disc, fileName: "Game.bin", romType: { platform } },
        { ...disc, fileName: "Game.cue" },
      ],
      result: { assets: [{ copiedInPlace: false }] },
    });
    workflowMocks.getIngestOutputBlob.mockImplementation(
      async (extracted) => new Blob([extracted.fileName === "Game.cue" ? cueSheet : "disc"]),
    );
  };

  it("uses the second disc's cue to name its picked 2048-byte track an ISO", async () => {
    const zip = new File(["zip"], "discs.zip");
    const sha1 = "b".repeat(40);
    await testOriginal(zip, { sha1 });
    const disc = { dispose: workflowMocks.outputDispose };
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [
        { ...disc, fileName: "First.cue" },
        { ...disc, fileName: "First.bin", checksums: { sha1: "a".repeat(40) } },
        { ...disc, fileName: "Second.cue" },
        { ...disc, fileName: "Second.bin", checksums: { sha1 } },
      ],
      result: { assets: [{ copiedInPlace: false }] },
    });
    workflowMocks.getIngestOutputBlob.mockImplementation(async ({ fileName }) => {
      if (fileName === "First.cue") return new Blob(['FILE "First.bin" BINARY\n  TRACK 01 MODE1/2352\n']);
      if (fileName === "Second.cue") return new Blob(['FILE "Second.bin" BINARY\n  TRACK 01 MODE1/2048\n']);
      return new Blob(["disc"]);
    });

    await expect(loadEmulatorRom(zip, zip.name)).resolves.toMatchObject({ fileName: "Second.iso" });
  });

  it("names an extracted 2048-byte-sector disc an ISO", async () => {
    extractDisc('FILE "Game.bin" BINARY\r\n  TRACK 01 MODE1/2048\r\n    INDEX 01 00:00:00\r\n');

    await expect(loadEmulatorRom(new Blob(["chd"]), "game.chd")).resolves.toMatchObject({
      checksum: "e".repeat(40),
      fileName: "Game.iso",
      platform: "Sega Saturn",
    });
  });

  it.each([
    ["a raw-sector track", 'FILE "Game.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n'],
    ["a track in another file", 'FILE "Other.bin" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n'],
  ])("keeps the BIN name for a cue with %s", async (_label, cueSheet) => {
    extractDisc(cueSheet);

    await expect(loadEmulatorRom(new Blob(["chd"]), "game.chd")).resolves.toMatchObject({ fileName: "Game.bin" });
  });

  it("keeps the BIN name for a PSP cue with several tracks", async () => {
    extractDisc(
      'FILE "Game.bin" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n  TRACK 02 AUDIO\n    INDEX 01 00:02:00\n',
      "Sony Playstation Portable",
    );

    await expect(loadEmulatorRom(new Blob(["zip"]), "game.zip")).resolves.toMatchObject({ fileName: "Game.bin" });
    expect(workflowMocks.prepareEmulatorDisc).not.toHaveBeenCalled();
  });

  const saturnCue = (tracks: readonly (readonly [file: string, mode: string])[]) =>
    tracks
      .map(
        ([file, mode], index) =>
          `${index && file === tracks[index - 1]?.[0] ? "" : `FILE "${file}" BINARY\n`}  TRACK 0${index + 1} ${mode}\n    INDEX 01 00:00:00\n`,
      )
      .join("");

  it.each([
    [
      "one BIN per track",
      ["Game (Track 1).bin", "Game (Track 2).bin"],
      saturnCue([
        ["Game (Track 1).bin", "MODE1/2352"],
        ["Game (Track 2).bin", "AUDIO"],
      ]),
    ],
    [
      "one BIN of all tracks",
      ["Game.bin"],
      saturnCue([
        ["Game.bin", "MODE1/2352"],
        ["Game.bin", "AUDIO"],
      ]),
    ],
  ])("plays a Saturn disc with audio tracks as a ZIP of its cue sheet and %s", async (_label, bins, cueSheet) => {
    const discId = "d".repeat(40);
    workflowMocks.probeRom.mockResolvedValueOnce({
      chd: { rawSha1: "c".repeat(40) },
      discId: discId,
      entries: [],
      platform: "Sega Saturn",
    });
    const disc = (stored: string, size: number, sha1: string) => ({
      checksums: { sha1 },
      dispose: workflowMocks.outputDispose,
      // As the engine reports them: a split disc's first track name drops "(Track 1)", its file keeps it.
      fileName: stored.replace(" (Track 1)", ""),
      path: `/work/${stored}`,
      size,
    });
    const cue = disc("Game.cue", 100, "9".repeat(40));
    const tracks = bins.map((stored, index) => disc(stored, 2352, `${index + 1}`.repeat(40)));
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [...tracks, cue],
      result: { assets: [{ copiedInPlace: false }] },
    });
    // Read for the 2048-byte check, then for the track list.
    workflowMocks.getIngestOutputBlob
      .mockResolvedValueOnce(new Blob([cueSheet]))
      .mockResolvedValueOnce(new Blob([cueSheet]));
    const release = vi.fn(async () => undefined);
    const bundle = new Blob(["zip"]);
    workflowMocks.prepareEmulatorDisc.mockResolvedValueOnce({ blob: bundle, release });

    const loaded = await loadEmulatorRom(new Blob(["chd"]), "game.chd");

    expect(loaded).toMatchObject({
      checksum: discId,
      expandedSizeBytes: 100 + bins.length * 2352,
      fileName: "game.zip",
      platform: "Sega Saturn",
      release,
    });
    expect(loaded.blob).toBe(bundle);
    // The earlier save of this file is still found under its first track file's SHA-1.
    await expect(loaded.saveIds?.()).resolves.toEqual(["1".repeat(40), discId]);
    expect(workflowMocks.prepareEmulatorDisc).toHaveBeenCalledWith(
      expect.objectContaining({ fileName: "Game.cue" }),
      discId,
      expect.anything(),
    );
    // The ZIP holds copies, so every extracted file is gone.
    expect(workflowMocks.outputDispose).toHaveBeenCalledTimes(bins.length + 1);
  });

  const loadSaturn = async (cueSheet: string, paths: readonly string[]) => {
    const output = (path: string) => ({
      checksums: { sha1: "1".repeat(40) },
      dispose: workflowMocks.outputDispose,
      fileName: path.slice(path.lastIndexOf("/") + 1),
      path,
      romType: { platform: "Sega Saturn" },
      size: 1,
    });
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: paths.map(output),
      result: { assets: [{ copiedInPlace: false }] },
    });
    workflowMocks.getIngestOutputBlob.mockImplementation(async () => new Blob([cueSheet]));
    workflowMocks.prepareEmulatorDisc.mockResolvedValueOnce({ blob: new Blob(["zip"]) });
    return loadEmulatorRom(new Blob(["zip"]), "game.zip");
  };
  const twoTracks = (first: string, second: string) =>
    saturnCue([
      [first, "MODE1/2352"],
      [second, "AUDIO"],
    ]);

  it.each([
    ["a Windows path", "C:\\rips\\Game (Track 1).bin", "/work/disc/Game (Track 1).bin", "Game (Track 1).bin"],
    ["a parent folder", "..\\other\\Game (Track 1).bin", "/work/disc/Game (Track 1).bin", "Game (Track 1).bin"],
    ["another folder", "Game (Track 1).bin", "/work/tracks/Game (Track 1).bin", "Game (Track 1).bin"],
    ["its own subfolder", "data\\Game (Track 1).bin", "/work/disc/data/Game (Track 1).bin", "data/Game (Track 1).bin"],
  ])("renames the cue reference when it names %s", async (_label, reference, stored, sheetName) => {
    await loadSaturn(twoTracks(reference, "game (track 2).BIN"), [
      stored,
      "/work/disc/Game (Track 2).bin",
      "/work/disc/Game.cue",
    ]);

    const [sheet] = workflowMocks.prepareEmulatorDisc.mock.calls[0] ?? [];
    expect(sheet.trackPaths).toEqual({
      [sheetName]: stored,
      "Game (Track 2).bin": "/work/disc/Game (Track 2).bin",
    });
    expect(sheet.text).toContain(`FILE "${sheetName}" BINARY\n`);
    expect(sheet.text).toContain('FILE "Game (Track 2).bin" BINARY\n');
  });

  it("takes the tracks beside the sheet when another folder holds the same names", async () => {
    await loadSaturn(twoTracks("1.bin", "2.bin"), [
      "/work/a/1.bin",
      "/work/a/2.bin",
      "/work/a/Game.cue",
      "/work/b/1.bin",
      "/work/b/2.bin",
    ]);

    const [sheet] = workflowMocks.prepareEmulatorDisc.mock.calls[0] ?? [];
    expect(sheet.trackPaths).toEqual({ "1.bin": "/work/a/1.bin", "2.bin": "/work/a/2.bin" });
  });

  it.each([
    ["several files share a base name", "C:\\x\\1.bin", "2.bin", ["/work/a/1.bin", "/work/b/1.bin"]],
    ["two references share one file", "C:\\x\\1.bin", "C:\\y\\1.bin", ["/work/a/1.bin"]],
    ["two tracks would share a name", "../a/1.bin", "../b/1.bin", ["/work/a/1.bin", "/work/b/1.bin"]],
  ])("plays the data BIN when %s", async (_label, first, second, bins) => {
    await loadSaturn(twoTracks(first, second), [...bins, "/work/disc/2.bin", "/work/disc/Game.cue"]);

    expect(workflowMocks.prepareEmulatorDisc).not.toHaveBeenCalled();
  });

  it("reads the game code of a two-track disc from its data track before packing it", async () => {
    const data = new Uint8Array(2352);
    data.set([0, ...Array<number>(10).fill(0xff), 0, 0, 2, 0, 1]);
    data.set(new TextEncoder().encode("SEGA SEGASATURN SEGA ENTERPRISESMK-81009  V1.000"), 16);
    const disc = (fileName: string, size: number) => ({
      checksums: { sha1: "1".repeat(40), [DISC_ID_ALGORITHM]: "d".repeat(40) },
      dispose: workflowMocks.outputDispose,
      fileName,
      path: `/work/${fileName}`,
      romType: { platform: "Sega Saturn" },
      size,
    });
    const tracks = [disc("Game (Track 1).bin", 2352), disc("Game (Track 2).bin", 2352)];
    const cue = disc("Game.cue", 100);
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [...tracks, cue],
      result: { assets: [{ copiedInPlace: false }] },
    });
    const cueSheet = tracks
      .map(
        ({ fileName }, index) => `FILE "${fileName}" BINARY\n  TRACK 0${index + 1} ${index ? "AUDIO" : "MODE1/2352"}\n`,
      )
      .join("");
    workflowMocks.getIngestOutputBlob
      .mockResolvedValueOnce(new Blob([cueSheet]))
      .mockResolvedValueOnce(new Blob([cueSheet]));
    workflowMocks.getIngestOutputFile.mockResolvedValueOnce(new File([data], "Game (Track 1).bin"));
    workflowMocks.prepareEmulatorDisc.mockResolvedValueOnce({ blob: new Blob(["zip"]) });

    const loaded = await loadEmulatorRom(new Blob(["chd"]), "game.chd");

    expect(loaded.gameCode).toBe("MK-81009");
    expect(workflowMocks.getIngestOutputFile).toHaveBeenCalledWith(tracks[0]);
  });

  it("plays a zipped PlayStation disc with audio tracks as a ZIP of its cue sheet and tracks", async () => {
    const discId = "d".repeat(40);
    const disc = (fileName: string, size: number, sha1: string) => ({
      checksums: { sha1, [DISC_ID_ALGORITHM]: discId },
      dispose: workflowMocks.outputDispose,
      fileName,
      path: `/work/${fileName}`,
      romType: { platform: "Sony PlayStation" },
      size,
    });
    const cue = disc("Game.cue", 100, "9".repeat(40));
    const tracks = [disc("Game.bin", 2352, "1".repeat(40))];
    const cueSheet = 'FILE "Game.bin" BINARY\n  TRACK 01 MODE2/2352\n  TRACK 02 AUDIO\n';
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [...tracks, cue],
      result: { assets: [{ copiedInPlace: false }] },
    });
    workflowMocks.getIngestOutputBlob
      .mockResolvedValueOnce(new Blob([cueSheet]))
      .mockResolvedValueOnce(new Blob([cueSheet]));
    workflowMocks.prepareEmulatorDisc.mockResolvedValueOnce({ blob: new Blob(["zip"]) });

    await expect(loadEmulatorRom(new Blob(["zip"]), "game.zip")).resolves.toMatchObject({
      checksum: discId,
      fileName: "game.zip",
      platform: "Sony PlayStation",
    });
    expect(workflowMocks.prepareEmulatorDisc).toHaveBeenCalledWith(
      expect.objectContaining({ fileName: "Game.cue" }),
      discId,
      expect.anything(),
    );
  });

  it("extracts a CHD the probe could not name a platform for", async () => {
    workflowMocks.probeRom.mockResolvedValueOnce({ chd: { rawSha1: "c".repeat(40) }, entries: [] });

    await loadEmulatorRom(new Blob(["chd"]), "game.chd");
    expect(workflowMocks.ingestRom).toHaveBeenCalled();
  });

  const archiveChd = () => {
    const disc = new Blob(["archived chd"]);
    workflowMocks.getIngestOutputFile.mockResolvedValueOnce(disc);
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [{ checksums: { sha1: "e".repeat(40) }, dispose: workflowMocks.outputDispose, fileName: "Game.chd" }],
      result: { assets: [] },
    });
    return disc;
  };

  it("plays an archived PlayStation 2 CHD from storage without extracting the disc", async () => {
    vi.stubGlobal("document", { documentElement: { dataset: { alphaToolsEnabled: "true" } } });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const disc = archiveChd();
    workflowMocks.probeRom.mockResolvedValueOnce({
      chd: { rawSha1: "c".repeat(40) },
      entries: [],
      platform: "Sony PlayStation 2",
    });

    const loaded = await loadEmulatorRom(new Blob(["zip"]), "game.zip");

    expect(loaded).toMatchObject({ checksum: "c".repeat(40), fileName: "Game.chd", platform: "Sony PlayStation 2" });
    expect(loaded.blob).toBe(disc);
    expect(workflowMocks.ingestRom).toHaveBeenCalledOnce();
    expect(workflowMocks.ingestRom.mock.calls[0]?.[2]).toMatchObject({ preserveNestedFormats: ["pbp", "chd"] });
    expect(workflowMocks.outputDispose).not.toHaveBeenCalled();
    await loaded.release?.();
    expect(workflowMocks.outputDispose).toHaveBeenCalledOnce();
  });

  it.each([
    ["Sega Saturn", "its core cannot read one"],
    ["Sony PlayStation", "its saves are stored under the extracted disc's SHA-1"],
  ])("extracts an archived %s CHD and drops the stored CHD, because %s", async (platform) => {
    archiveChd();
    workflowMocks.probeRom.mockResolvedValueOnce({ chd: { rawSha1: "c".repeat(40) }, entries: [], platform });

    await expect(loadEmulatorRom(new Blob(["zip"]), "game.zip")).resolves.toMatchObject({ fileName: "game.nes" });
    expect(workflowMocks.ingestRom).toHaveBeenCalledTimes(2);
    expect(workflowMocks.ingestRom.mock.calls[1]?.[2]).toMatchObject({
      preserveNestedFormats: ["pbp"],
      splitBin: false,
    });
    expect(workflowMocks.outputDispose).toHaveBeenCalled();
  });

  it("rejects a CHD whose header has no SHA-1", async () => {
    workflowMocks.probeRom.mockResolvedValueOnce({ entries: [], platform: "Sony PlayStation" });

    await expect(loadEmulatorRom(new Blob(["chd"]), "game.chd")).rejects.toThrow("carries no SHA-1");
  });
});

describe("pickEmulatorRomOutput", () => {
  const archiveOutput = (path: string, sha1: string) =>
    ({ checksums: { sha1 }, fileName: path.split("/").pop(), path: `/work/out/${path}` }) as unknown as ArchiveOutput;
  const outputs = [
    archiveOutput("EU/game.nes", "a".repeat(40)),
    archiveOutput("US/game.nes", "b".repeat(40)),
    archiveOutput("disc.cue", "c".repeat(40)),
  ];

  it.each([
    { label: "checksum", picked: { sha1: "b".repeat(40) } },
    { label: "path in the archive", picked: { entryPath: "US/game.nes" } },
    { label: "path when no checksum matches", picked: { entryPath: "US/game.nes", sha1: "d".repeat(40) } },
  ])("plays the pick found by its $label, even beside a disc sheet", ({ picked }) => {
    expect(pickEmulatorRomOutput(outputs, picked)).toBe(outputs[1]);
  });

  it("throws when the archive produced no files", () => {
    expect(() => pickEmulatorRomOutput([])).toThrow("did not produce any files");
  });

  it("prefers a ROM-extension output over an earlier non-ROM file", () => {
    const rom = output("game.nes");
    expect(pickEmulatorRomOutput([output("readme.txt"), rom])).toBe(rom);
  });

  it("prefers a ROM with an emulator core over one without", () => {
    const withCore = output("game.nes");
    expect(pickEmulatorRomOutput([output("disc.iso"), withCore])).toBe(withCore);
  });

  it("falls back to the first ROM when no output has a core", () => {
    const first = output("disc.iso");
    expect(pickEmulatorRomOutput([output("notes.txt"), first, output("disc2.iso")])).toBe(first);
  });

  it("falls back to the first output when nothing matches a ROM extension", () => {
    const first = output("readme.txt");
    expect(pickEmulatorRomOutput([first, output("cover.png")])).toBe(first);
  });
});

describe("renameRomToOutput", () => {
  it("keeps the output stem and takes the ROM's extension", () => {
    expect(renameRomToOutput("my-hack.zip", "Legend of Zelda, The (U).nes")).toBe("my-hack.nes");
  });

  it("is the identity when the output was not an archive", () => {
    expect(renameRomToOutput("my-hack.nes", "my-hack.nes")).toBe("my-hack.nes");
  });

  it("handles a ROM without an extension", () => {
    expect(renameRomToOutput("my-hack.zip", "ROMFILE")).toBe("my-hack");
  });
});

describe("complete-disc PS1 PBP loading", () => {
  const disc = { discId: "SLUS12345", iso: buildPbpDiscBytes(32, 7) };

  it.each([1, 2, 5])("bundles all %i compressed discs with validated end offsets", async (discCount) => {
    const blob = new Blob([buildPbp(Array.from({ length: discCount }, () => disc))]);
    const bundle = new Blob(["complete playlist bundle"]);
    const signal = new AbortController().signal;
    const checksum = (discCount === 1 ? "a" : "f").repeat(40);
    workflowMocks.probeRom.mockResolvedValue({
      entries: [],
      pbp: { discCount, storedBlockCount: 0, hasIndexEndOffsets: true },
    });
    workflowMocks.prepareEmulatorPbp.mockResolvedValue({
      blob: bundle,
      checksum,
      expandedSizeBytes: discCount * disc.iso.length,
    });
    await expect(loadEmulatorRom(blob, "Original.PBP", { signal })).resolves.toEqual({
      blob: bundle,
      checksum,
      expandedSizeBytes: discCount * disc.iso.length,
      fileName: "Original.zip",
      platform: "Sony PlayStation",
    });
    expect(workflowMocks.prepareEmulatorPbp).toHaveBeenCalledWith(
      blob,
      "Original.PBP",
      discCount,
      expect.objectContaining({ signal }),
    );
    expect(workflowMocks.ingestRom).not.toHaveBeenCalled();
    expect(workflowMocks.checksumSetInput).not.toHaveBeenCalled();
  });

  it.each([1, 2, 5])("prepares all %i discs when a PBP contains stored blocks", async (discCount) => {
    const blob = new Blob([buildPbp(Array.from({ length: discCount }, () => disc))]);
    const bundle = new Blob(["complete native playlist bundle"]);
    const signal = new AbortController().signal;
    workflowMocks.probeRom.mockResolvedValue({
      entries: [],
      pbp: { discCount, storedBlockCount: 1, hasIndexEndOffsets: true },
    });
    workflowMocks.prepareEmulatorPbp.mockResolvedValue({
      blob: bundle,
      checksum: "a".repeat(40),
      expandedSizeBytes: discCount * disc.iso.length,
    });
    await expect(loadEmulatorRom(blob, "Game.pbp", { signal })).resolves.toEqual({
      blob: bundle,
      checksum: "a".repeat(40),
      expandedSizeBytes: discCount * disc.iso.length,
      fileName: "Game.zip",
      platform: "Sony PlayStation",
    });
    expect(workflowMocks.prepareEmulatorPbp).toHaveBeenCalledWith(
      blob,
      "Game.pbp",
      discCount,
      expect.objectContaining({ signal }),
    );
    expect(workflowMocks.ingestRom).not.toHaveBeenCalled();
    expect(workflowMocks.checksumSetInput).not.toHaveBeenCalled();
  });

  it.each([1, 2, 5])("bundles all %i compressed discs when end offsets are absent", async (discCount) => {
    const blob = new Blob([buildPbp(Array.from({ length: discCount }, () => disc))]);
    const bundle = new Blob(["complete bundle"]);
    workflowMocks.probeRom.mockResolvedValue({
      entries: [],
      pbp: { discCount, storedBlockCount: 0, hasIndexEndOffsets: false },
    });
    workflowMocks.prepareEmulatorPbp.mockResolvedValue({ blob: bundle, checksum: "a".repeat(40) });
    const loaded = await loadEmulatorRom(blob, "Game.pbp");
    expect(loaded.blob).toBe(bundle);
    expect(loaded.fileName).toBe("Game.zip");
    expect(workflowMocks.prepareEmulatorPbp).toHaveBeenCalledWith(blob, "Game.pbp", discCount, expect.anything());
  });

  it("rejects a stored-block bundle without its save checksum", async () => {
    workflowMocks.probeRom.mockResolvedValue({
      entries: [],
      pbp: { discCount: 2, storedBlockCount: 1, hasIndexEndOffsets: true },
    });
    workflowMocks.prepareEmulatorPbp.mockResolvedValue({ blob: new Blob(["zip"]), checksum: undefined });
    await expect(loadEmulatorRom(new Blob([buildPbp([disc, disc])]), "Game.pbp")).rejects.toThrow("PBP SHA-1");
  });

  it("keeps empty-PSAR PSP homebrew on the in-place ingest path", async () => {
    const header = new Uint8Array(40);
    header.set([0, 80, 66, 80]);
    for (let offset = 8; offset < 40; offset += 4) new DataView(header.buffer).setUint32(offset, 40, true);
    const blob = new Blob([header]);
    workflowMocks.probeRom.mockResolvedValue({ entries: [], platform: "Sony Playstation Portable" });
    workflowMocks.ingestRom.mockResolvedValue({
      outputs: [],
      result: {
        assets: [{ copiedInPlace: true, checksums: { sha1: "b".repeat(40) }, platform: "Sony Playstation Portable" }],
      },
    });
    await expect(loadEmulatorRom(blob, "EBOOT.PBP")).resolves.toEqual({
      blob,
      checksum: "b".repeat(40),
      fileName: "EBOOT.PBP",
      platform: "Sony Playstation Portable",
    });
    expect(workflowMocks.checksumSetInput).not.toHaveBeenCalled();
  });

  it.each([
    "does not contain a supported PS1 DATA.PSAR signature",
    "has non-monotonic PBP section offsets",
    "has an out-of-range PBP section offset",
    "is too small to be a pbp container",
  ])("propagates parser validation: %s", async (message) => {
    workflowMocks.probeRom.mockRejectedValue(new Error(message));
    await expect(loadEmulatorRom(new Blob(["invalid"]), "Game.pbp")).rejects.toThrow(message);
    expect(workflowMocks.ingestRom).not.toHaveBeenCalled();
    expect(workflowMocks.checksumSetInput).not.toHaveBeenCalled();
  });

  it("propagates bundle hashing failures", async () => {
    workflowMocks.probeRom.mockResolvedValue({
      entries: [],
      pbp: { discCount: 2, storedBlockCount: 0, hasIndexEndOffsets: true },
    });
    workflowMocks.prepareEmulatorPbp.mockRejectedValue(new Error("hash failed"));
    await expect(loadEmulatorRom(new Blob([buildPbp([disc, disc])]), "Game.pbp")).rejects.toThrow("hash failed");
    expect(workflowMocks.checksumDispose).not.toHaveBeenCalled();
  });

  it("forwards bundle progress and preserves cancellation", async () => {
    const onProgress = vi.fn();
    const signal = new AbortController().signal;
    const error = new DOMException("Cancelled", "AbortError");
    workflowMocks.probeRom.mockResolvedValue({
      entries: [],
      pbp: { discCount: 2, storedBlockCount: 0, hasIndexEndOffsets: true },
    });
    workflowMocks.prepareEmulatorPbp.mockImplementation(async (_blob, _name, _count, options) => {
      options.onProgress({ label: "Preparing discs", percent: 42, stage: "decompress" });
      throw error;
    });
    await expect(loadEmulatorRom(new Blob([buildPbp([disc, disc])]), "Game.pbp", { onProgress, signal })).rejects.toBe(
      error,
    );
    expect(workflowMocks.prepareEmulatorPbp).toHaveBeenCalledWith(
      expect.any(Blob),
      "Game.pbp",
      2,
      expect.objectContaining({ signal, onProgress: expect.any(Function) }),
    );
    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({ label: "Preparing discs", percent: 42 }));
    expect(workflowMocks.checksumDispose).not.toHaveBeenCalled();
  });

  it("requires a valid whole-PBP save checksum", async () => {
    workflowMocks.probeRom.mockResolvedValue({
      entries: [],
      pbp: { discCount: 2, storedBlockCount: 0, hasIndexEndOffsets: true },
    });
    workflowMocks.prepareEmulatorPbp.mockResolvedValue({ blob: new Blob(["zip"]), checksum: "invalid" });
    await expect(loadEmulatorRom(new Blob([buildPbp([disc, disc])]), "Game.pbp")).rejects.toThrow("PBP SHA-1");
    expect(workflowMocks.checksumDispose).not.toHaveBeenCalled();
  });
});

it.each([1, 2, 5])("prepares the selected archived %i-disc PBP and disposes all outputs", async (discCount) => {
  const snapshot = new Blob(["inner PBP"]);
  const disposeOther = vi.fn(async () => undefined);
  workflowMocks.getIngestOutputBlob.mockResolvedValueOnce(snapshot);
  workflowMocks.ingestRom.mockResolvedValueOnce({
    outputs: [
      { checksums: { sha1: "a".repeat(40) }, dispose: workflowMocks.outputDispose, fileName: "Game.pbp" },
      { checksums: { sha1: "b".repeat(40) }, dispose: disposeOther, fileName: "Other.pbp" },
    ],
    result: { assets: [] },
  });
  workflowMocks.probeRom.mockResolvedValueOnce({ pbp: { discCount } });
  const bundle = new Blob(["bundle"]);
  workflowMocks.prepareEmulatorPbp.mockResolvedValueOnce({
    blob: bundle,
    checksum: "c".repeat(40),
    expandedSizeBytes: 123,
  });
  const loaded = await loadEmulatorRom(new Blob(["outer ZIP"]), "Outer.zip");
  expect(workflowMocks.ingestRom).toHaveBeenCalledWith(
    expect.any(Blob),
    "Outer.zip",
    expect.objectContaining({ preserveNestedFormats: ["pbp", "chd"] }),
  );
  expect(workflowMocks.probeRom).toHaveBeenCalledWith(snapshot, "Game.pbp", expect.any(Object));
  expect(workflowMocks.prepareEmulatorPbp).toHaveBeenCalledWith(snapshot, "Game.pbp", discCount, expect.any(Object));
  expect(loaded).toEqual({
    blob: bundle,
    checksum: "c".repeat(40),
    expandedSizeBytes: 123,
    fileName: "Game.zip",
    platform: "Sony PlayStation",
  });
  expect(workflowMocks.outputDispose).toHaveBeenCalledOnce();
  expect(disposeOther).toHaveBeenCalledOnce();
  expect(workflowMocks.outputDispose.mock.invocationCallOrder[0]).toBeLessThan(
    workflowMocks.prepareEmulatorPbp.mock.invocationCallOrder[0] ?? 0,
  );
});

it("disposes archived outputs when retained PBP validation fails", async () => {
  workflowMocks.ingestRom.mockResolvedValueOnce({
    outputs: [{ checksums: { sha1: "a".repeat(40) }, dispose: workflowMocks.outputDispose, fileName: "Invalid.pbp" }],
    result: { assets: [] },
  });
  workflowMocks.probeRom.mockRejectedValueOnce(new Error("invalid PBP"));
  await expect(loadEmulatorRom(new Blob(["zip"]), "Outer.zip")).rejects.toThrow("invalid PBP");
  expect(workflowMocks.outputDispose).toHaveBeenCalledOnce();
});

it("keeps archived PSP PBP bytes and whole-file identity", async () => {
  const snapshot = new Blob(["PSP"]);
  workflowMocks.getIngestOutputBlob.mockResolvedValueOnce(snapshot);
  workflowMocks.ingestRom
    .mockResolvedValueOnce({
      outputs: [{ checksums: { sha1: "a".repeat(40) }, dispose: workflowMocks.outputDispose, fileName: "EBOOT.PBP" }],
      result: { assets: [] },
    })
    .mockResolvedValueOnce({
      outputs: [],
      result: {
        assets: [{ copiedInPlace: true, checksums: { sha1: "a".repeat(40) }, platform: "Sony PlayStation Portable" }],
      },
    });
  workflowMocks.probeRom.mockResolvedValueOnce({ platform: "Sony PlayStation Portable" });
  const loaded = await loadEmulatorRom(new Blob(["zip"]), "Outer.zip");
  expect(loaded.blob).toBe(snapshot);
  expect(loaded.checksum).toBe("a".repeat(40));
  expect(workflowMocks.prepareEmulatorPbp).not.toHaveBeenCalled();
  expect(workflowMocks.outputDispose).toHaveBeenCalledOnce();
});

it("leaves archive ROM selection interactive and uses the first returned ROM", async () => {
  const disposeOther = vi.fn(async () => undefined);
  workflowMocks.ingestRom.mockImplementationOnce(async (_blob, _fileName, options) => {
    expect(options.interactiveSelectionEnabled).not.toBe(false);
    return {
      outputs: [
        { checksums: { sha1: "a".repeat(40) }, dispose: workflowMocks.outputDispose, fileName: "First.nes" },
        { checksums: { sha1: "b".repeat(40) }, dispose: disposeOther, fileName: "Second.nes" },
      ],
      result: { assets: [] },
    };
  });
  const loaded = await loadEmulatorRom(new Blob(["archive"]), "Games.zip");
  expect(loaded.fileName).toBe("First.nes");
  expect(workflowMocks.getIngestOutputFile).toHaveBeenCalledOnce();
  expect(workflowMocks.getIngestOutputFile).toHaveBeenCalledWith(expect.objectContaining({ fileName: "First.nes" }));
  // Only the chosen ROM's output stays for the player; the rest go right away.
  expect(disposeOther).toHaveBeenCalledOnce();
  expect(workflowMocks.outputDispose).not.toHaveBeenCalled();
  await loaded.release?.();
  expect(workflowMocks.outputDispose).toHaveBeenCalledOnce();
});

describe("Z3DS 3DS files", () => {
  const ingestPayload = (fileName: string) =>
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [
        {
          checksums: { sha1: "e".repeat(40) },
          dispose: workflowMocks.outputDispose,
          fileName,
          romType: { platform: "Nintendo 3DS" },
        },
      ],
      result: { assets: [{ copiedInPlace: false }] },
    });

  it.each([
    ["Game.zcci", "Game.cci", "Game.zcci"],
    ["Game.zcxi", "Game.cxi", "Game.zcxi"],
    ["Homebrew.z3dsx", "Homebrew.3dsx", "Homebrew.z3dsx"],
    ["Game.z3ds", "Game.cci", "Game.zcci"],
  ])("hands %s to Azahar compressed, keyed by the payload's SHA-1", async (source, payload, played) => {
    ingestPayload(payload);
    const blob = new Blob(["z3ds"]);

    await expect(loadEmulatorRom(blob, source)).resolves.toEqual({
      blob,
      checksum: "e".repeat(40),
      fileName: played,
      platform: "Nintendo 3DS",
    });
    expect(workflowMocks.getIngestOutputBlob).not.toHaveBeenCalled();
    expect(workflowMocks.outputDispose).toHaveBeenCalledOnce();
  });

  it.each([
    ["Game.zcia", "Game.cia"],
    ["Old.z3ds", "Old.3ds"],
  ])("plays the payload of %s decompressed when Azahar cannot read it compressed", async (source, payload) => {
    ingestPayload(payload);
    const extracted = new Blob(["payload"]);
    workflowMocks.getIngestOutputFile.mockResolvedValueOnce(extracted);

    await expect(loadEmulatorRom(new Blob(["z3ds"]), source)).resolves.toEqual({
      blob: extracted,
      checksum: "e".repeat(40),
      fileName: payload,
      platform: "Nintendo 3DS",
      release: expect.any(Function),
    });
  });
});

describe("encrypted 3DS games", () => {
  /** A cartridge image whose one partition's NCCH header carries the no-crypto flag only when decrypted. */
  const cartridge = (encrypted: boolean) => {
    const bytes = new Uint8Array(0x4200);
    bytes.set([0x4e, 0x43, 0x53, 0x44], 0x100);
    new DataView(bytes.buffer).setUint32(0x120, 0x20, true);
    bytes.set([0x4e, 0x43, 0x43, 0x48], 0x4100);
    bytes[0x418f] = encrypted ? 0x00 : 0x04;
    return bytes;
  };
  const ingestBare = () =>
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [],
      result: { assets: [{ checksums: { sha1: "b".repeat(40) }, copiedInPlace: true, platform: "Nintendo 3DS" }] },
    });
  const ingestPayload = (fileName: string, bytes: Uint8Array) => {
    workflowMocks.readIngestOutputRange.mockImplementation(async (_output, offset, length) =>
      bytes.slice(offset, offset + length),
    );
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [
        {
          checksums: { sha1: "e".repeat(40) },
          dispose: workflowMocks.outputDispose,
          fileName,
          romType: { platform: "Nintendo 3DS" },
        },
      ],
      result: { assets: [{ copiedInPlace: false }] },
    });
  };

  it("stops an encrypted cartridge image before the player starts it", async () => {
    ingestBare();

    await expect(loadEmulatorRom(new Blob([cartridge(true)]), "Game.3ds")).rejects.toThrow(/encrypted/);
  });

  it("plays a decrypted cartridge image", async () => {
    ingestBare();
    const blob = new Blob([cartridge(false)]);

    await expect(loadEmulatorRom(blob, "Game.3ds")).resolves.toMatchObject({ blob, fileName: "Game.3ds" });
  });

  it("reads only the header of a compressed game and stops it when encrypted", async () => {
    ingestPayload("Game.cci", cartridge(true));

    await expect(loadEmulatorRom(new Blob(["z3ds"]), "Game.zcci")).rejects.toThrow(/encrypted/);
    expect(workflowMocks.getIngestOutputBlob).not.toHaveBeenCalled();
    expect(workflowMocks.outputDispose).toHaveBeenCalledOnce();
  });

  it("stops an encrypted game that had to be decompressed", async () => {
    ingestPayload("Old.3ds", cartridge(true));
    workflowMocks.getIngestOutputFile.mockResolvedValueOnce(new Blob([cartridge(true)]));

    await expect(loadEmulatorRom(new Blob(["z3ds"]), "Old.z3ds")).rejects.toThrow(/encrypted/);
    expect(workflowMocks.outputDispose).toHaveBeenCalledOnce();
  });

  it("leaves other systems' ROMs alone", async () => {
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [],
      result: { assets: [{ checksums: { sha1: "b".repeat(40) }, copiedInPlace: true }] },
    });

    await expect(loadEmulatorRom(new Blob([cartridge(true)]), "game.nes")).resolves.toMatchObject({
      fileName: "game.nes",
    });
  });
});

describe("GameCube and Wii discs", () => {
  const discProbe = (platform: string) => ({ entries: [], gameId: "GXTE01", platform });

  it.each(["game.rvz", "game.wia", "game.gcz", "game.ciso", "game.iso", "game.gcm"])(
    "passes a GameCube %s through unextracted and unhashed",
    async (name) => {
      workflowMocks.probeRom.mockResolvedValue(discProbe("Nintendo GameCube"));
      const blob = new Blob(["disc"]);
      const loaded = await loadEmulatorRom(blob, name);
      expect(loaded).toMatchObject({ blob, fileName: name, platform: "Nintendo GameCube" });
      expect(loaded.checksum).toMatch(/^[0-9a-f]{40}$/);
      expect(workflowMocks.ingestRom).not.toHaveBeenCalled();
    },
  );

  describe("save identity", () => {
    const DISC_BYTES = 9 * 1024 * 1024;
    const disc = (change?: { offset: number }) => {
      const bytes = new Uint8Array(DISC_BYTES);
      if (change) bytes[change.offset] = 0xff;
      return new Blob([bytes]);
    };
    const checksumOf = async (blob: Blob) => {
      workflowMocks.probeRom.mockResolvedValue(discProbe("Nintendo GameCube"));
      return (await loadEmulatorRom(blob, "game.iso")).checksum;
    };

    it("is the same for the same bytes under another name", async () => {
      workflowMocks.probeRom.mockResolvedValue(discProbe("Nintendo GameCube"));
      const renamed = await loadEmulatorRom(disc(), "renamed.rvz");
      expect(renamed.checksum).toBe(await checksumOf(disc()));
    });

    it.each([
      ["a byte in the disc header", disc({ offset: 0x420 })],
      ["a byte in the first sampled piece", disc({ offset: 8 * 1024 * 1024 })],
      ["one more byte", new Blob([new Uint8Array(DISC_BYTES + 1)])],
    ])("changes for %s", async (_change, changed) => {
      expect(await checksumOf(changed)).not.toBe(await checksumOf(disc()));
    });
  });

  it("does not extract a Wii RVZ either, so Test picks its core by platform", async () => {
    workflowMocks.probeRom.mockResolvedValue(discProbe("Nintendo Wii"));
    await expect(loadEmulatorRom(new Blob(["disc"]), "wii.rvz")).resolves.toMatchObject({ platform: "Nintendo Wii" });
    expect(workflowMocks.ingestRom).not.toHaveBeenCalled();
  });

  it("uses the unified direct-disc path for a PlayStation ISO without calling ingestRom", async () => {
    workflowMocks.probeRom.mockResolvedValue({
      discId: "8".repeat(40),
      entries: [],
      gameId: "SLUS00001",
      platform: "Sony PlayStation",
    });
    await expect(loadEmulatorRom(new Blob(["disc"]), "psx.iso")).resolves.toMatchObject({
      checksum: "8".repeat(40),
      fileName: "psx.iso",
      gameCode: "SLUS00001",
      platform: "Sony PlayStation",
    });
    expect(workflowMocks.ingestRom).not.toHaveBeenCalled();
  });

  it.each([
    ["Sony Playstation Portable", "ULUS10000"],
    ["Sony PlayStation 2", "SLUS-20062"],
  ])("keeps the full SHA-1 as the save ID of a %s ISO", async (platform, gameId) => {
    const sha1 = "b".repeat(40);
    const blob = new Blob(["disc"]);
    workflowMocks.probeRom.mockResolvedValue({ entries: [], gameId, platform });
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [],
      result: { assets: [{ checksums: { sha1 }, copiedInPlace: true, platform }] },
    });

    const loaded = await loadEmulatorRom(blob, "game.iso");

    expect(loaded).toMatchObject({ blob, checksum: sha1, fileName: "game.iso", platform });
    expect(loaded.saveIds).toBeUndefined();
    // A save from the build that named these images by samples is still looked up.
    expect(resolveSaveId).toHaveBeenCalledExactlyOnceWith(sha1, expect.any(Function), { keepShared: true });
    const sampled = await crypto.subtle.digest(
      "SHA-1",
      await new Blob([`${gameId}:${blob.size}:`, blob]).arrayBuffer(),
    );
    const readIds = resolveSaveId.mock.calls[0]?.[1] as () => Promise<string[]>;
    await expect(readIds()).resolves.toEqual([
      Array.from(new Uint8Array(sampled), (byte) => byte.toString(16).padStart(2, "0")).join(""),
    ]);
  });

  it("loads an ISO the usual way when the probe cannot read it", async () => {
    workflowMocks.probeRom.mockRejectedValue(new Error("unreadable"));
    await loadEmulatorRom(new Blob(["disc"]), "odd.iso");
    expect(workflowMocks.ingestRom).toHaveBeenCalledOnce();
  });

  it("extracts a container whose probe names no disc platform", async () => {
    workflowMocks.probeRom.mockResolvedValue({ entries: [] });
    await loadEmulatorRom(new Blob(["disc"]), "unknown.rvz");
    expect(workflowMocks.ingestRom).toHaveBeenCalledOnce();
  });
});

describe("one save for every format of a disc", () => {
  const DISC_ID = "9".repeat(40);
  const saveIdsOf = async (blob: Blob, name: string) => {
    const loaded = await loadEmulatorRom(blob, name);
    return { ids: await loaded.saveIds?.(), saveId: loaded.checksum };
  };
  const bareBin = (platform: string) =>
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [],
      result: {
        assets: [{ checksums: { "disc-id": DISC_ID, sha1: "b".repeat(40) }, copiedInPlace: true, platform }],
      },
    });
  const chd = (platform: string) =>
    workflowMocks.probeRom.mockResolvedValueOnce({
      chd: { rawSha1: "c".repeat(40) },
      discId: DISC_ID,
      entries: [],
      platform,
    });

  it("names a PlayStation BIN and CHD alike", async () => {
    bareBin("Sony PlayStation");
    await expect(saveIdsOf(new Blob(["bin"]), "game.bin")).resolves.toEqual({
      ids: ["b".repeat(40), DISC_ID],
      saveId: DISC_ID,
    });
    expect(workflowMocks.ingestRom.mock.calls[0]?.[2]).toMatchObject({ checksumAlgorithms: ["sha1", "disc-id"] });
    chd("Sony PlayStation");
    await expect(saveIdsOf(new Blob(["chd"]), "game.chd")).resolves.toEqual({
      ids: ["c".repeat(40), DISC_ID],
      saveId: DISC_ID,
    });
    expect(workflowMocks.probeRom.mock.calls[0]?.[2]).toMatchObject({ discId: true });
  });

  it.each(["game.z3ds", "game.zcci"])("hashes %s as before, because it cannot hold a CD", async (name) => {
    await loadEmulatorRom(new Blob(["game"]), name);
    expect(workflowMocks.ingestRom.mock.calls[0]?.[2]).toMatchObject({ checksumAlgorithms: ["sha1"] });
  });

  it("takes an extracted Saturn CHD's ID from the CHD, and hashes nothing more for it", async () => {
    chd("Sega Saturn");
    await expect(saveIdsOf(new Blob(["chd"]), "game.chd")).resolves.toEqual({
      ids: ["a".repeat(40), DISC_ID],
      saveId: DISC_ID,
    });
    expect(workflowMocks.ingestRom.mock.calls[0]?.[2]).toMatchObject({ checksumAlgorithms: ["sha1"] });
  });

  it("knows both IDs that an archived CHD has had", async () => {
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [{ checksums: { sha1: "e".repeat(40) }, dispose: workflowMocks.outputDispose, fileName: "Game.chd" }],
      result: { assets: [] },
    });
    chd("Sony PlayStation");
    await expect(saveIdsOf(new Blob(["zip"]), "game.zip")).resolves.toEqual({
      ids: ["a".repeat(40), "c".repeat(40), DISC_ID],
      saveId: DISC_ID,
    });
  });

  it("names a one-disc PBP like the disc's BIN", async () => {
    workflowMocks.probeRom.mockResolvedValue({
      entries: [],
      pbp: { discCount: 1, hasIndexEndOffsets: true, storedBlockCount: 0 },
    });
    workflowMocks.prepareEmulatorPbp.mockResolvedValue({
      blob: new Blob(["bundle"]),
      checksum: "b".repeat(40),
      discId: DISC_ID,
      expandedSizeBytes: 1,
    });
    await expect(saveIdsOf(new Blob(["pbp"]), "Game.pbp")).resolves.toEqual({
      ids: ["b".repeat(40), DISC_ID],
      saveId: DISC_ID,
    });
  });

  it("keeps a PlayStation 2 disc's own SHA-1, because its save is the shared memory card", async () => {
    vi.stubGlobal("document", { documentElement: { dataset: { alphaToolsEnabled: "true" } } });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    chd("Sony PlayStation 2");
    await expect(saveIdsOf(new Blob(["chd"]), "game.chd")).resolves.toEqual({
      ids: undefined,
      saveId: "c".repeat(40),
    });
    expect(resolveSaveId).not.toHaveBeenCalled();
  });

  it("names a GameCube disc by its decoded contents and reads the old ID only when asked", async () => {
    workflowMocks.probeRom.mockResolvedValue({ entries: [], gameId: "GXTE01", platform: "Nintendo GameCube" });
    const oldId = (await loadEmulatorRom(new Blob(["disc"]), "game.rvz")).checksum;
    workflowMocks.probeRom.mockResolvedValue({
      discId: DISC_ID,
      entries: [],
      gameId: "GXTE01",
      platform: "Nintendo GameCube",
    });
    const blob = new Blob(["disc"]);
    const read = vi.spyOn(blob, "slice");
    const loaded = await loadEmulatorRom(blob, "game.rvz");
    expect(loaded.checksum).toBe(DISC_ID);
    expect(read).not.toHaveBeenCalled();
    await expect(loaded.saveIds?.()).resolves.toEqual([oldId, DISC_ID]);
    await loaded.saveIds?.();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("names a GameCube disc out of an archive like the loose disc", async () => {
    workflowMocks.ingestRom.mockResolvedValueOnce({
      outputs: [
        {
          checksums: { "disc-id": DISC_ID, sha1: "e".repeat(40) },
          dispose: workflowMocks.outputDispose,
          fileName: "Game.iso",
          romType: { platform: "Nintendo GameCube" },
        },
      ],
      result: { assets: [] },
    });
    await expect(saveIdsOf(new Blob(["zip"]), "game.zip")).resolves.toEqual({
      ids: ["e".repeat(40), DISC_ID],
      saveId: DISC_ID,
    });
  });

  it("plays under the ID that the save lookup returns", async () => {
    chd("Sony PlayStation");
    resolveSaveId.mockImplementationOnce(async (_sharedId: string, readIds: () => Promise<string[]>) => {
      const [own] = await readIds();
      return own;
    });
    await expect(saveIdsOf(new Blob(["chd"]), "game.chd")).resolves.toMatchObject({ saveId: "c".repeat(40) });
  });
});
