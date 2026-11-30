import { describe, expect, it, vi } from "vitest";
import { countDiscsToCompress, withPlaylistZipProgress } from "../../src/lib/runtime/playlist-zip-progress.ts";
import type { RomWeaverRunJsonEvent } from "../../src/wasm/generated/rom-weaver-rust-types.d.ts";

const { playlistWrite } = vi.hoisted(() => ({ playlistWrite: vi.fn() }));
vi.mock("../../src/lib/runtime/wasm-playlist-commands.ts", () => ({
  invokeRomWeaverPlaylistPlan: vi.fn(),
  invokeRomWeaverPlaylistWrite: playlistWrite,
}));
vi.mock("../../src/storage/vfs/runtime-output.ts", () => ({ createRuntimeOutputFromVfs: vi.fn(async () => ({})) }));
vi.mock("../../src/workers/protocol/browser-virtual-files.ts", () => ({
  registerBrowserVirtualFile: () => () => undefined,
}));
vi.mock("../../src/platform/browser/workflow-runtime-vfs-cleanup.ts", () => ({ browserVfs: { remove: vi.fn() } }));

const event = (fields: Partial<RomWeaverRunJsonEvent>): RomWeaverRunJsonEvent =>
  ({
    command: "compress",
    details: null,
    family: "container",
    format: "chd",
    label: "",
    percent: null,
    stage: "create",
    status: "running",
    ...fields,
  }) as RomWeaverRunJsonEvent;

const discStart = () => event({ command: "playlist", family: "command", format: "playlist", stage: "compress" });
const chd = (percent: number) => event({ percent });
const rvz = (percent: number) => event({ format: "rvz", percent });
const store = (percent: number) => event({ format: "zip", percent });
const finished = () =>
  event({
    command: "playlist",
    family: "command",
    format: "playlist",
    percent: 100,
    stage: "playlist",
    status: "succeeded",
  });

/** The percents a page sees when the engine reports `events`, in order. */
const shownPercents = (discsToCompress: number, events: RomWeaverRunJsonEvent[]) => {
  const seen: Array<number | null> = [];
  const listener = withPlaylistZipProgress(discsToCompress, (mapped) => seen.push(mapped.percent));
  for (const next of events) listener?.(next);
  return seen;
};

const everyPercent = (from: number, to: number, make: (percent: number) => RomWeaverRunJsonEvent) =>
  Array.from({ length: to - from + 1 }, (_, index) => make(from + index));

describe("playlist ZIP progress", () => {
  it("runs once from 0 to 100 across a CHD disc, an RVZ disc, and the store", () => {
    const seen = shownPercents(2, [
      event({ command: "playlist", family: "command", format: "playlist", stage: "playlist" }),
      discStart(),
      ...everyPercent(1, 100, chd),
      discStart(),
      ...everyPercent(1, 100, rvz),
      ...everyPercent(0, 100, store),
      finished(),
    ]);
    const percents = seen.filter((percent): percent is number => percent !== null);

    expect(percents).toEqual([...percents].sort((left, right) => left - right));
    // Two discs weigh 1 each and the store 0.1, so the total is 2.1.
    // The expected values are 1 / 2.1, 2 / 2.1, and 2.05 / 2.1.
    expect(seen[1 + 50]).toBeCloseTo(23.81, 2);
    expect(seen[101]).toBeCloseTo(47.62, 2);
    expect(seen[202]).toBeCloseTo(95.24, 2);
    expect(seen[203 + 50]).toBeCloseTo(97.62, 2);
    expect(Math.max(...percents.slice(0, -1))).toBe(99);
    expect(percents.at(-1)).toBe(100);
  });

  it("keeps a restarted stage from moving the percent back", () => {
    const seen = shownPercents(2, [discStart(), chd(60), chd(100), chd(5), discStart(), chd(10), store(0)]);

    expect(seen).toEqual([
      null,
      expect.closeTo(28.57, 2),
      expect.closeTo(47.62, 2),
      expect.closeTo(47.62, 2),
      null,
      expect.closeTo(52.38, 2),
      expect.closeTo(95.24, 2),
    ]);
  });

  it("maps the store alone onto the whole bar when no disc is compressed", () => {
    const seen = shownPercents(0, [store(0), store(50), store(100), finished()]);

    expect(seen).toEqual([0, 50, 99, 100]);
  });

  it("leaves events without a percent as they are", () => {
    const listener = vi.fn();
    const noPercent = discStart();
    withPlaylistZipProgress(1, listener)?.(noPercent);

    expect(listener).toHaveBeenCalledWith(noPercent);
  });

  it("counts the discs that --compress compresses, leaving CHDs and RVZs as they are", () => {
    const discs = ["a/Game (Disc 1).cue", "Game (Disc 2).CHD", "Game (Disc 3).iso", "Game (Disc 4).rvz"];

    expect(countDiscsToCompress(discs, true)).toBe(2);
    expect(countDiscsToCompress(discs, false)).toBe(0);
  });
});

describe("writeBrowserPlaylistZip progress", () => {
  it("hands the page one percent across the discs and the store", async () => {
    const { writeBrowserPlaylistZip } = await import("../../src/platform/browser/browser-playlist-api.ts");
    playlistWrite.mockImplementation(async ({ onEvent }: { onEvent?: (event: RomWeaverRunJsonEvent) => void }) => {
      for (const next of [discStart(), chd(100), discStart(), chd(50), store(0), store(100)]) onEvent?.(next);
    });
    const seen: number[] = [];

    await writeBrowserPlaylistZip({
      discs: ["Game (Disc 1).cue", "Game (Disc 2).cue"],
      files: [
        { file: new File(["one"], "Game (Disc 1).cue"), path: "Game (Disc 1).cue" },
        { file: new File(["two"], "Game (Disc 2).cue"), path: "Game (Disc 2).cue" },
      ],
      name: "Game",
      onEvent: (mapped) => {
        if (typeof mapped.percent === "number") seen.push(mapped.percent);
      },
      zip: { compress: true, layout: "flat", rename: false },
    });

    expect(seen.map((percent) => Math.round(percent))).toEqual([48, 71, 95, 99]);
  });
});
