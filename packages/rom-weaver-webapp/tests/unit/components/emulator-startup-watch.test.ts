// @vitest-environment happy-dom
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStartupWatchScript } from "../../../src/public/react/components/emulator-startup-watch.ts";

type PlayerWindow = Window & {
  EJS_emulator?: { failedToStart?: boolean };
  __romWeaverGameStarted?: boolean;
  __romWeaverReportCoreProblems?: () => void;
};

const player = window as unknown as PlayerWindow;

const watch = () => {
  const posted = vi.spyOn(window.parent, "postMessage").mockImplementation(() => undefined);
  const context = { clearInterval, document, setInterval, window };
  runInNewContext(createStartupWatchScript("game"), context);
  return posted;
};
const showLoading = (text: string) => {
  document.body.innerHTML = `<div class="ejs_loading_text">${text}</div>`;
};

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = "";
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete player.EJS_emulator;
  delete player.__romWeaverGameStarted;
  delete player.__romWeaverReportCoreProblems;
});

describe("player startup watch", () => {
  it("waits while a loaded emulator waits for Start", () => {
    player.EJS_emulator = {};
    const posted = watch();
    vi.advanceTimersByTime(200_000);
    expect(posted).not.toHaveBeenCalled();
  });

  it("reports loading text that stays the same for 90 seconds, not one that moves", () => {
    player.EJS_emulator = {};
    const reportProblems = vi.fn();
    player.__romWeaverReportCoreProblems = reportProblems;
    const posted = watch();
    showLoading("Download 10%");
    vi.advanceTimersByTime(60_000);
    showLoading("Download 20%");
    vi.advanceTimersByTime(90_000);
    expect(posted).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(posted).toHaveBeenCalledWith(expect.objectContaining({ kind: "startup-failed", reason: "stalled" }), "*");
    expect(reportProblems).toHaveBeenCalledOnce();
  });

  it("waits for Start after a load that was slower than one check", () => {
    const posted = watch();
    vi.advanceTimersByTime(2_000);
    player.EJS_emulator = {};
    vi.advanceTimersByTime(200_000);
    expect(posted).not.toHaveBeenCalled();
  });

  it("stays quiet once the game has started", () => {
    player.__romWeaverGameStarted = true;
    const posted = watch();
    vi.advanceTimersByTime(200_000);
    expect(posted).not.toHaveBeenCalled();
  });
});
