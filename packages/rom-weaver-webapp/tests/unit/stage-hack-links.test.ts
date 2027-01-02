import { afterEach, describe, expect, it, vi } from "vitest";
import { configureLogger } from "../../src/lib/logging.ts";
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
  configureLogger({ level: "warn", sink: null });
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

  it("goes on without links that do not load in time, and says so", async () => {
    vi.useFakeTimers();
    const log = vi.fn();
    configureLogger({ sink: log });
    loadIdentifyHackLinks.mockReturnValue(new Promise(() => undefined));
    const { staged } = stage(true);
    await vi.runAllTimersAsync();
    await expect(staged).resolves.toEqual([]);
    expect(log.mock.calls[0]?.[0].details.reason).toMatch(/^ROM hack links did not finish within/);
  });
});
