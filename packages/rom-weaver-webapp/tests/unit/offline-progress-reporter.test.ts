import { describe, expect, it, vi } from "vitest";
import {
  createCoalescedRefresh,
  createOfflineProgressReporter,
} from "../../src/webapp/pwa/offline-progress-reporter.ts";

const state = (cachedBytes: number, totalBytes = 1000) => ({
  cachedBytes,
  totalBytes,
  cachedFiles: cachedBytes,
  totalFiles: 1000,
  pendingUnits: 1,
  ready: false,
  transferredBytes: 0,
  transferBytesIncomplete: false,
});

describe("offline progress reporter", () => {
  it("reports percentage changes without waiting and suppresses unchanged percentages", async () => {
    let bytes = 30;
    const report = vi.fn();
    const reporter = createOfflineProgressReporter(async () => state(bytes), report, vi.fn());
    await reporter.update();
    bytes = 39;
    await reporter.update();
    bytes = 40;
    await reporter.update();
    bytes = 50;
    await reporter.update();
    expect(report.mock.calls.map(([progress]) => progress.cachedBytes)).toEqual([30, 40, 50]);
  });

  it("reports files cached in the install's tail while the byte share stays put", async () => {
    let files = 500;
    const report = vi.fn();
    const reporter = createOfflineProgressReporter(
      async () => ({ ...state(996), cachedFiles: files, fileTail: { cachedFiles: 400, fraction: 0.9 } }),
      report,
      vi.fn(),
    );
    await reporter.update();
    files = 600;
    await reporter.update();
    expect(report.mock.calls.map(([progress]) => progress.cachedFiles)).toEqual([500, 600]);
  });

  it("coalesces chunks while a read is pending and flushes the latest state", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let bytes = 30;
    const read = vi.fn(async () => {
      await gate;
      return state(bytes);
    });
    const report = vi.fn();
    const reporter = createOfflineProgressReporter(read, report, vi.fn());
    void reporter.update();
    for (bytes = 31; bytes <= 60; bytes += 1) void reporter.update();
    expect(read).toHaveBeenCalledTimes(1);
    release();
    await reporter.flush();
    expect(read).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(state(61));
  });

  it("uses file percentages when byte totals are unavailable", async () => {
    let files = 30;
    const report = vi.fn();
    const reporter = createOfflineProgressReporter(async () => state(files, 0), report, vi.fn());
    await reporter.update();
    files = 39;
    await reporter.update();
    files = 40;
    await reporter.update();
    expect(report.mock.calls.map(([progress]) => progress.cachedFiles)).toEqual([30, 40]);
  });

  it("always delivers a forced phase completion with an unchanged percentage", async () => {
    const report = vi.fn();
    const reporter = createOfflineProgressReporter(async () => state(40), report, vi.fn());
    await reporter.update();
    await reporter.update(true);
    expect(report).toHaveBeenCalledTimes(2);
  });

  it("reports a failed read and allows later progress", async () => {
    const error = new Error("cache unavailable");
    const read = vi.fn().mockRejectedValueOnce(error).mockResolvedValue(state(40));
    const report = vi.fn();
    const onError = vi.fn();
    const reporter = createOfflineProgressReporter(read, report, onError);
    await reporter.update();
    expect(onError).toHaveBeenCalledWith(error);
    await reporter.update();
    expect(report).toHaveBeenCalledWith(state(40));
  });
});

describe("coalesced refresh", () => {
  it("runs one refresh for a burst of requests, and the last run starts after the last request", async () => {
    const releases: Array<() => void> = [];
    const started: number[] = [];
    let requests = 0;
    const refresh = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          started.push(requests);
          releases.push(resolve);
        }),
    );
    const cacheRefresh = createCoalescedRefresh(refresh, () => undefined);
    cacheRefresh.request();
    requests += 1;
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    // 100 files cache while the first refresh reads.
    for (let file = 0; file < 100; file += 1) {
      cacheRefresh.request();
      requests += 1;
    }
    releases.shift()?.();
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
    releases.shift()?.();
    await cacheRefresh.settled();
    expect(refresh).toHaveBeenCalledTimes(2);
    // The second run saw every request made before it started.
    expect(started).toEqual([1, 101]);
  });

  it("reports a failed refresh and keeps running later requests", async () => {
    const onError = vi.fn();
    const refresh = vi.fn().mockRejectedValueOnce(new Error("cache read failed")).mockResolvedValue(undefined);
    const cacheRefresh = createCoalescedRefresh(refresh, onError);
    cacheRefresh.request();
    await cacheRefresh.settled();
    cacheRefresh.request();
    await cacheRefresh.settled();
    expect(onError).toHaveBeenCalledWith(new Error("cache read failed"));
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
