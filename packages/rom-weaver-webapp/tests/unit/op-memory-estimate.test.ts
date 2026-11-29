import { describe, expect, it } from "vitest";
import {
  estimateOpWorkingSetBytes,
  estimateScheduledThreads,
  isMobileRuntime,
  resolveAppleMobileSharedMemoryMaximumPages,
  resolveMemoryCeilingBytes,
} from "../../src/lib/runtime/op-memory-estimate.ts";
import type { RomWeaverCommand, RomWeaverRunInput } from "../../src/wasm/index.ts";
import { createOperationScheduler } from "../../src/workers/rom-weaver/runner-scheduler.ts";

const MIB = 1024 * 1024;
const GIB = 1024 * 1024 * 1024;
const BASE = 16 * MIB;

const topLevel = (type: string): RomWeaverCommand => ({ args: {}, type }) as unknown as RomWeaverCommand;
const patch = (patchType: string): RomWeaverCommand =>
  ({ args: { args: {}, type: patchType }, type: "patch" }) as unknown as RomWeaverCommand;

const dryRun = (command: RomWeaverCommand): RomWeaverRunInput =>
  ({ command, dry_run: true, output: {} }) as RomWeaverRunInput;
const playlist = (args: object): RomWeaverCommand => ({ args, type: "playlist" }) as unknown as RomWeaverCommand;

describe("estimateOpWorkingSetBytes", () => {
  it("returns the base estimate when the input size is unknown", () => {
    expect(estimateOpWorkingSetBytes(topLevel("compress"), 0)).toBe(BASE);
    expect(estimateOpWorkingSetBytes(topLevel("compress"), Number.NaN)).toBe(BASE);
    expect(estimateOpWorkingSetBytes(topLevel("extract"), -5)).toBe(BASE);
  });

  it("scales compress by 1.5x over the input", () => {
    expect(estimateOpWorkingSetBytes(topLevel("compress"), 100 * MIB)).toBe(BASE + 150 * MIB);
  });

  it("scales extract and patch-apply by 2x for the decoded payload", () => {
    expect(estimateOpWorkingSetBytes(topLevel("extract"), 100 * MIB)).toBe(BASE + 200 * MIB);
    expect(estimateOpWorkingSetBytes(patch("apply"), 100 * MIB)).toBe(BASE + 200 * MIB);
  });

  it("keeps metadata scans (probe) light", () => {
    expect(estimateOpWorkingSetBytes(topLevel("probe"), 100 * MIB)).toBe(BASE + 25 * MIB);
  });

  it("treats checksum/trim as a single streamed copy", () => {
    expect(estimateOpWorkingSetBytes(topLevel("checksum"), 100 * MIB)).toBe(BASE + 100 * MIB);
    expect(estimateOpWorkingSetBytes(topLevel("trim"), 100 * MIB)).toBe(BASE + 100 * MIB);
  });
});

describe("resolveMemoryCeilingBytes", () => {
  it("derives half of device memory, clamped to the maximum", () => {
    expect(resolveMemoryCeilingBytes({ navigator: { deviceMemory: 8 } })).toBe(2 * GIB);
    expect(resolveMemoryCeilingBytes({ navigator: { deviceMemory: 4 } })).toBe(2 * GIB);
    expect(resolveMemoryCeilingBytes({ navigator: { deviceMemory: 2 } })).toBe(1 * GIB);
  });

  it("clamps tiny device memory up to the minimum", () => {
    expect(resolveMemoryCeilingBytes({ navigator: { deviceMemory: 0.5 } })).toBe(512 * MIB);
  });

  it("falls back when device memory is unavailable", () => {
    expect(resolveMemoryCeilingBytes({})).toBe(Math.floor(1.5 * GIB));
    expect(resolveMemoryCeilingBytes(null)).toBe(Math.floor(1.5 * GIB));
  });

  it("caps mobile runtimes at 1 GiB regardless of reported/absent device memory", () => {
    // iOS Safari: no deviceMemory exposed, so the 1.5 GiB fallback is capped down to the mobile ceiling.
    const iosSafari =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
    expect(resolveMemoryCeilingBytes({ navigator: { userAgent: iosSafari } })).toBe(1 * GIB);
    // iPadOS desktop mode masquerades as MacIntel with touch - still mobile, still capped.
    expect(
      resolveMemoryCeilingBytes({ navigator: { maxTouchPoints: 5, platform: "MacIntel", userAgent: "Macintosh" } }),
    ).toBe(1 * GIB);
    // Android Chrome reports a generous deviceMemory; the mobile cap lowers the 2 GiB clamp to 1 GiB.
    const androidChrome =
      "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36";
    expect(resolveMemoryCeilingBytes({ navigator: { deviceMemory: 8, userAgent: androidChrome } })).toBe(1 * GIB);
  });

  it("never raises a smaller mobile ceiling up to the cap", () => {
    const lowAndroid =
      "Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36";
    expect(resolveMemoryCeilingBytes({ navigator: { deviceMemory: 0.5, userAgent: lowAndroid } })).toBe(512 * MIB);
  });

  it("leaves desktop runtimes uncapped by the mobile ceiling", () => {
    const desktopSafari = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";
    expect(resolveMemoryCeilingBytes({ navigator: { deviceMemory: 8, userAgent: desktopSafari } })).toBe(2 * GIB);
  });
});

describe("resolveAppleMobileSharedMemoryMaximumPages", () => {
  it("caps Apple mobile shared WASM memory without changing Android or desktop allocation", () => {
    const iosSafari =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
    const androidChrome = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36";
    expect(resolveAppleMobileSharedMemoryMaximumPages({ navigator: { userAgent: iosSafari } })).toBe(16384);
    expect(resolveAppleMobileSharedMemoryMaximumPages({ navigator: { userAgent: androidChrome } })).toBeUndefined();
    expect(
      resolveAppleMobileSharedMemoryMaximumPages({ navigator: { userAgent: "Mozilla/5.0 (Macintosh)" } }),
    ).toBeUndefined();
  });
});

describe("isMobileRuntime", () => {
  const iosSafari =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
  const androidChrome = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36";
  const desktopChrome =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36";

  it("covers Android as well as Apple mobile", () => {
    expect(isMobileRuntime({ navigator: { userAgent: iosSafari } })).toBe(true);
    // Runner lifecycle limits MUST recognize mobile budgets independently of the Apple-only shared-memory cap.
    expect(isMobileRuntime({ navigator: { userAgent: androidChrome } })).toBe(true);
    expect(resolveAppleMobileSharedMemoryMaximumPages({ navigator: { userAgent: androidChrome } })).toBeUndefined();
  });

  it("leaves desktop runtimes alone", () => {
    expect(isMobileRuntime({ navigator: { userAgent: desktopChrome } })).toBe(false);
    expect(isMobileRuntime({ navigator: { userAgent: "Mozilla/5.0 (Macintosh)" } })).toBe(false);
  });

  it("detects iPadOS desktop mode, which reports MacIntel with touch", () => {
    expect(isMobileRuntime({ navigator: { maxTouchPoints: 5, platform: "MacIntel" } })).toBe(true);
    expect(isMobileRuntime({ navigator: { maxTouchPoints: 0, platform: "MacIntel" } })).toBe(false);
  });

  it("treats a missing navigator as desktop rather than throwing", () => {
    expect(isMobileRuntime({})).toBe(false);
    expect(isMobileRuntime(null)).toBe(false);
  });
});

describe("estimateScheduledThreads", () => {
  it("reserves a single thread for sequential operations regardless of size", () => {
    expect(estimateScheduledThreads(patch("apply"), 500 * MIB, 8)).toBe(1);
    expect(estimateScheduledThreads(patch("validate"), 500 * MIB, 8)).toBe(1);
    expect(estimateScheduledThreads(topLevel("trim"), 500 * MIB, 8)).toBe(1);
  });

  it("returns 0 for thread-less operations", () => {
    expect(estimateScheduledThreads(topLevel("probe"), 100 * MIB, 0)).toBe(0);
    expect(estimateScheduledThreads(topLevel("list"), 100 * MIB, 0)).toBe(0);
  });

  it("keeps compress heavy: full requested thread count regardless of size", () => {
    expect(estimateScheduledThreads(topLevel("compress"), 0, 8)).toBe(8);
    expect(estimateScheduledThreads(topLevel("compress"), 2 * MIB, 8)).toBe(8);
    expect(estimateScheduledThreads(topLevel("compress"), 1024 * MIB, 8)).toBe(8);
    expect(estimateScheduledThreads(topLevel("compress"), 48 * MIB, 8)).toBe(8);
  });

  it("gives a CHD playlist its full requested thread count", () => {
    expect(estimateScheduledThreads(playlist({ chd: true }), 2 * MIB, 8)).toBe(8);
    expect(estimateScheduledThreads(playlist({ chd: true }), 1024 * MIB, 8)).toBe(8);
  });

  it.each([{ chd: true }, { chd: false }, {}])("reserves no thread for a playlist dry run with %j", (args) => {
    expect(estimateScheduledThreads(dryRun(playlist(args)), 1024 * MIB, 8)).toBe(0);
  });

  it("admits a playlist dry run beside a CHD playlist write that holds the whole budget", async () => {
    const scheduler = createOperationScheduler({ maxConcurrency: 4, totalThreadBudget: 8 });
    const write = playlist({ chd: true });
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const running = scheduler.schedule(
      { paths: new Set(), threads: estimateScheduledThreads(write, 1024 * MIB, 8) },
      () => held,
    );
    const planning = scheduler.schedule(
      { paths: new Set(), threads: estimateScheduledThreads(dryRun(write), 1024 * MIB, 8) },
      async () => undefined,
    );
    expect(scheduler.inFlightCount).toBe(2);
    expect(scheduler.waitingCount).toBe(0);
    release();
    await Promise.all([running, planning]);
  });

  it("gives a playlist that does not write CHD its full requested thread count", () => {
    expect(estimateScheduledThreads(playlist({}), 1024 * MIB, 8)).toBe(8);
    expect(estimateScheduledThreads(playlist({ chd: false }), 1024 * MIB, 8)).toBe(8);
  });

  it("keeps a zero requested budget at zero for a CHD playlist", () => {
    expect(estimateScheduledThreads(playlist({ chd: true }), 1024 * MIB, 0)).toBe(0);
  });

  it("never exceeds the requested thread count", () => {
    expect(estimateScheduledThreads(topLevel("compress"), 1024 * MIB, 2)).toBe(2);
  });
});
