import { afterEach, describe, expect, it, vi } from "vitest";
import { stageHackLinks } from "../../src/platform/browser/stage-hack-links.ts";

const { loadIdentifyHackLinks } = vi.hoisted(() => ({ loadIdentifyHackLinks: vi.fn() }));
vi.mock("../../src/platform/browser/identify-packs.ts", () => ({
  abandonStalledIdentifyDownloads: vi.fn(),
  loadIdentifyHackLinks,
}));

const stage = (includeHackLinks: boolean) => {
  const stageSources = vi.fn(async () => ["staged"]);
  const staged = stageHackLinks({ stageSources } as never, { includeHackLinks, signal: undefined });
  return { staged, stageSources };
};

afterEach(() => {
  vi.useRealTimers();
  loadIdentifyHackLinks.mockReset();
});

describe("stageHackLinks", () => {
  it("stages the link data under its own path", async () => {
    const blob = new Blob(["{}"]);
    loadIdentifyHackLinks.mockResolvedValue({ blob, fileName: "hack-links.json" });
    const { staged, stageSources } = stage(true);
    await expect(staged).resolves.toEqual(["staged"]);
    expect(stageSources).toHaveBeenCalledWith([
      {
        fallbackFileName: "hack-links.json",
        pathPrefix: "identify-hack-links",
        pathPrefixInPath: true,
        scope: "checksum",
        source: blob,
      },
    ]);
  });

  it("stages nothing when no links are wanted or available", async () => {
    await expect(stage(false).staged).resolves.toEqual([]);
    expect(loadIdentifyHackLinks).not.toHaveBeenCalled();
    loadIdentifyHackLinks.mockResolvedValue(undefined);
    await expect(stage(true).staged).resolves.toEqual([]);
  });

  it("goes on without links that do not load in time", async () => {
    vi.useFakeTimers();
    loadIdentifyHackLinks.mockReturnValue(new Promise(() => undefined));
    const { staged } = stage(true);
    await vi.runAllTimersAsync();
    await expect(staged).resolves.toEqual([]);
  });
});
