import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureLogger } from "../../src/lib/logging.ts";
import type { PlaylistSourceFile } from "../../src/platform/browser/browser-playlist-api.ts";
import { identifyPlaylistDisc } from "../../src/platform/browser/playlist-identify.ts";

const identify = vi.hoisted(() => ({ identifyRom: vi.fn() }));
vi.mock("../../src/platform/browser/browser-api.ts", () => ({ identifyRom: identify.identifyRom }));

const source = (path: string, text = "") => ({ file: new File([text], path.split("/").at(-1) ?? path), path });

const CUE =
  'FILE "Game (Track 1).bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\nFILE "Game (Track 2).BIN" BINARY\n';

/** An identify result with one candidate per entry, each holding the titles it matched. */
const resultOf = (...candidates: Array<{ status: string; titles: string[] }>) => ({
  candidates: candidates.map(({ status, titles }) => ({ matches: titles.map((name) => ({ name })), status })),
  status: "matched",
});

beforeEach(() => {
  identify.identifyRom.mockReset();
});

describe("identifyPlaylistDisc", () => {
  it("names the game from the match, with the sheet's track files beside it as companions", async () => {
    const files: PlaylistSourceFile[] = [
      source("Final Fantasy VII/Game.cue", CUE),
      source("Final Fantasy VII/Game (Track 1).bin"),
      source("final fantasy vii/Game (Track 2).bin"),
      source("Final Fantasy VII/game (track 2).bin"),
      source("Other/Game (Track 1).bin"),
    ];
    identify.identifyRom.mockResolvedValue(
      resultOf({ status: "matched", titles: ["Final Fantasy VII (USA) (Disc 1)"] }),
    );

    const { identification, name } = await identifyPlaylistDisc({ discPath: "Final Fantasy VII/Game.cue", files });

    expect(name).toBe("Final Fantasy VII (USA)");
    expect(identification?.status).toBe("matched");
    const [sheet, fileName, options] = identify.identifyRom.mock.calls[0] as [File, string, { companionFiles: File[] }];
    expect(fileName).toBe("Game.cue");
    expect(sheet).toBe(files[0]?.file);
    expect(options.companionFiles).toEqual([files[1]?.file, files[3]?.file]);
  });

  it("reads the track files of a GDI, quoted or not", async () => {
    const gdi = '3\n1 0 4 2352 track01.bin 0\n2 600 0 2352 "track 02.raw" 0\n3 45000 4 2352 track03.bin 0\n';
    const files = [
      source("gdi/disc.gdi", gdi),
      source("gdi/track01.bin"),
      source("gdi/track 02.raw"),
      source("gdi/other.bin"),
    ];
    identify.identifyRom.mockResolvedValue(resultOf({ status: "matched", titles: ["Game (USA)"] }));

    await identifyPlaylistDisc({ discPath: "gdi/disc.gdi", files });

    const [, , options] = identify.identifyRom.mock.calls[0] as [File, string, { companionFiles: File[] }];
    expect(options.companionFiles).toEqual([files[1]?.file, files[2]?.file]);
  });

  it("identifies a disc image that is not a sheet by itself", async () => {
    const files = [source("Game (Disc 1).chd")];
    identify.identifyRom.mockResolvedValue(
      resultOf({ status: "ambiguous", titles: ["Game (USA) (Disc 1)", "Game (USA) (Disc 1)"] }),
    );

    expect((await identifyPlaylistDisc({ discPath: "Game (Disc 1).chd", files })).name).toBe("Game (USA)");
    expect(identify.identifyRom.mock.calls[0]?.[2]).toEqual({ companionFiles: [], signal: undefined });
  });

  it("hands the Identify drawer the matched track, or the first one when nothing matched", async () => {
    const files = [source("Game.cue", CUE)];
    identify.identifyRom.mockResolvedValue(
      resultOf({ status: "unknown", titles: [] }, { status: "matched", titles: ["Game (USA) (Disc 1)"] }),
    );
    expect((await identifyPlaylistDisc({ discPath: "Game.cue", files })).identification?.status).toBe("matched");

    identify.identifyRom.mockResolvedValue(resultOf({ status: "unknown", titles: [] }));
    expect((await identifyPlaylistDisc({ discPath: "Game.cue", files })).identification?.status).toBe("unknown");
  });

  it.each([
    ["no match", resultOf({ status: "unknown", titles: [] })],
    ["matches of different games", resultOf({ status: "ambiguous", titles: ["Game A (USA)", "Game B (USA)"] })],
  ])("gives no name for %s", async (_label, result) => {
    identify.identifyRom.mockResolvedValue(result);
    expect((await identifyPlaylistDisc({ discPath: "Game.chd", files: [source("Game.chd")] })).name).toBe("");
  });

  it("keeps the title as the database spells it, for the page to clean", async () => {
    identify.identifyRom.mockResolvedValue(resultOf({ status: "matched", titles: ["Game: Part 1 (Disc 1)"] }));
    expect((await identifyPlaylistDisc({ discPath: "Game.chd", files: [source("Game.chd")] })).name).toBe(
      "Game: Part 1",
    );
  });

  it("gives no name when the disc is not among the files, or identifying fails", async () => {
    expect(await identifyPlaylistDisc({ discPath: "Missing.chd", files: [source("Game.chd")] })).toEqual({ name: "" });
    expect(identify.identifyRom).not.toHaveBeenCalled();

    identify.identifyRom.mockRejectedValue(new Error("identify data could not load"));
    expect(await identifyPlaylistDisc({ discPath: "Game.chd", files: [source("Game.chd")] })).toEqual({ name: "" });
  });
});

describe("identifyPlaylistDisc log", () => {
  const log = vi.fn();
  const files = [source("Game.chd")];
  const logged = () =>
    log.mock.calls.map(([{ details, level, message, namespace }]) => ({ details, level, message, namespace }));

  beforeEach(() => {
    log.mockReset();
    configureLogger({ level: "debug", sink: log });
  });
  afterEach(() => configureLogger({ level: "warn", sink: null }));

  it("records the names it found", async () => {
    identify.identifyRom.mockResolvedValue(resultOf({ status: "ambiguous", titles: ["Game A (USA)", "Game B (USA)"] }));
    await identifyPlaylistDisc({ discPath: "Game.chd", files });
    expect(logged()).toEqual([
      {
        details: { discPath: "Game.chd", names: ["Game A (USA)", "Game B (USA)"], status: "matched" },
        level: "debug",
        message: "identified the playlist's game",
        namespace: "playlist-identify",
      },
    ]);
  });

  it("warns about a failure, but not about a missing disc or a cancel", async () => {
    await identifyPlaylistDisc({ discPath: "Missing.chd", files });
    identify.identifyRom.mockRejectedValue(new Error("identify data could not load"));
    await identifyPlaylistDisc({ discPath: "Game.chd", files, signal: AbortSignal.abort() });
    expect(logged()).toEqual([]);

    await identifyPlaylistDisc({ discPath: "Game.chd", files, signal: new AbortController().signal });
    await identifyPlaylistDisc({ discPath: "Game.chd", files });
    const warning = {
      details: {
        discPath: "Game.chd",
        error: expect.objectContaining({ message: "identify data could not load" }),
      },
      level: "warn",
      message: "could not identify the playlist's game",
      namespace: "playlist-identify",
    };
    expect(logged()).toEqual([warning, warning]);
  });
});
