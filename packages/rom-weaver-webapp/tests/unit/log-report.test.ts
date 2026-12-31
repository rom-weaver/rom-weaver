// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

const loadHeader = async (build?: Record<string, unknown>, channel = "prod") => {
  vi.resetModules();
  vi.stubGlobal("__ROM_WEAVER_BUILD_INFO__", build);
  document.documentElement.dataset.channel = channel;
  const { formatLogReportHeader } = await import("../../src/webapp/log-report.ts");
  return formatLogReportHeader;
};

const BUILD = {
  commitHash: "0123456789abcdef",
  commitsSinceVersion: 225,
  dirtyHash: "",
  gitBranch: "main",
  version: "0.30.0",
};

describe("the lines that open a copied log", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.channel;
    window.history.replaceState(null, "", "/");
  });

  it("name the build, the browser and the device", async () => {
    vi.stubGlobal("screen", { height: 844, width: 390 });
    vi.stubGlobal("devicePixelRatio", 3);
    vi.stubGlobal("navigator", { hardwareConcurrency: 6, platform: "iPhone", userAgent: "Test Browser/1.0" });
    vi.stubGlobal("crossOriginIsolated", true);
    window.history.replaceState(null, "", "/emulator");
    const header = (await loadHeader(BUILD, "nightly"))({
      logLevel: "warn",
      startedAt: "2026-12-31T06:00:00.000Z",
    });
    expect(header.split("\n")).toEqual([
      "rom-weaver 0.30.0+225, commit 01234567, nightly",
      "Browser: Test Browser/1.0",
      "Device: iPhone, screen 390x844 at 3x, 6 CPU threads",
      "Page: /emulator, browser tab, shared memory on",
      "Log: level warn, from 2026-12-31T06:00:00.000Z",
    ]);
  });

  it("name a release without a distance, and an unstamped build", async () => {
    const released = await loadHeader({ ...BUILD, commitsSinceVersion: 0 });
    expect(released({ logLevel: "warn", startedAt: undefined })).toMatch(
      /^rom-weaver 0\.30\.0, commit 01234567, production\n/,
    );
    const unstamped = await loadHeader(undefined, "dev");
    expect(unstamped({ logLevel: "warn", startedAt: undefined })).toMatch(/^rom-weaver development build, dev\n/);
  });

  it("leave out the rest of the page's address", async () => {
    window.history.replaceState(null, "", "/emulator?play=https://user:secret@nas.example.test/roms#token");
    const header = (await loadHeader(BUILD))({ logLevel: "debug", startedAt: undefined });
    expect(header).toContain("Page: /emulator, ");
    expect(header).not.toMatch(/secret|nas\.example|token|https?:/);
  });

  it("give a log from the last visit no level or page of the current visit", async () => {
    const formatHeader = await loadHeader(BUILD);
    const header = formatHeader({ lastVisit: true, logLevel: "warn", startedAt: "2026-12-30T06:00:00.000Z" });
    expect(header).toContain("\nLog: from 2026-12-30T06:00:00.000Z\n");
    expect(header).toContain("That visit may have used another version.");
    expect(header).not.toMatch(/Page:|level/);
    expect(formatHeader({ lastVisit: true, logLevel: "warn", startedAt: undefined })).not.toMatch(/Page:|Log:/);
  });
});
