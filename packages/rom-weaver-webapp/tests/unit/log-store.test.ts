// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createLogger } from "../../src/lib/logging.ts";
import type { LogRecord } from "../../src/types/logging.ts";
import {
  getLogEntries,
  installLogStore,
  parseRustTraceRecord,
  subscribeLogEntries,
} from "../../src/webapp/log-store.ts";

/**
 * Rust `tracing` lines arrive embedded in log messages; the log dialog's
 * caller column depends on this parse to show the actual Rust target.
 */

const record = (message: string): LogRecord =>
  ({ level: "trace", message, namespace: "runtime:rom-weaver", timestamp: "2026-06-12T00:00:00.000Z" }) as LogRecord;

describe("parseRustTraceRecord", () => {
  it("re-attributes a rust tracing line to its target", () => {
    const parsed = parseRustTraceRecord(
      record("2026-06-12T23:54:42.544000Z TRACE rom_weaver_core::context: planning thread usage budget=10"),
    );
    expect(parsed.namespace).toBe("rom_weaver_core::context");
    expect(parsed.level).toBe("trace");
    expect(parsed.message).toBe("planning thread usage budget=10");
    expect(parsed.timestamp).toBe("2026-06-12T23:54:42.544000Z");
  });

  it("maps rust levels and keeps multi-line payloads", () => {
    const parsed = parseRustTraceRecord(record("2026-06-12T00:00:01Z WARN rom_weaver_app: fallback\nsecond line"));
    expect(parsed.level).toBe("warn");
    expect(parsed.namespace).toBe("rom_weaver_app");
    expect(parsed.message).toBe("fallback\nsecond line");
  });

  it("leaves ordinary records untouched", () => {
    const plain = record("thread pool command post worker=12 id=1");
    expect(parseRustTraceRecord(plain)).toEqual(plain);
  });
});

/**
 * The buffer is the browser hot path under trace logging: pushes must stay
 * cheap (no synchronous React notify per line) and bounded (capped ring).
 */
describe("log store buffer", () => {
  // installLogStore chains the real console sink, so the thousands of pushes
  // below would otherwise land in CI output verbatim. Nothing here asserts on
  // console.
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("coalesces notifications instead of firing one per push", () => {
    installLogStore();
    let notifications = 0;
    const unsubscribe = subscribeLogEntries(() => {
      notifications += 1;
    });
    const log = createLogger("test-buffer");
    for (let i = 0; i < 50; i += 1) log.warn(`line ${i}`);
    // The flush is deferred to the next frame, so a burst of pushes notifies
    // listeners zero times synchronously rather than once per line.
    expect(notifications).toBe(0);
    unsubscribe();
  });

  it("caps the buffer and keeps the newest lines in order", () => {
    installLogStore();
    const log = createLogger("test-buffer");
    // Mirrors MAX_LOG_LINES in src/webapp/log-store.ts (the constant is
    // module-private, so keep this literal in sync if the cap changes).
    const maxLogLines = 2500;
    const pushed = maxLogLines + 150;
    for (let i = 0; i < pushed; i += 1) log.warn(`entry ${i}`);
    const entries = getLogEntries();
    expect(entries.length).toBe(maxLogLines);
    // Oldest lines are dropped: the first kept entry is the (pushed - cap)th.
    expect(entries[0]?.message).toBe(`entry ${pushed - maxLogLines}`);
    expect(entries.at(-1)?.message).toBe(`entry ${pushed - 1}`);
  });
});

/** The session log in localStorage. After a reload, it shows what a crashed page did. */
describe("log store persistence", () => {
  const QUOTA = 5 * 1024 * 1024;

  /** A page that draws a frame every 16 ms. Its storage takes `writeMs` per write and is full at 5 MB. */
  const openStore = async ({ otherChars = 0, writeMs = 0 } = {}) => {
    vi.resetModules();
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => setTimeout(callback, 16));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => Date.now() + clock);
    const stored = new Map<string, string>();
    let writes = 0;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      removeItem: (key: string) => stored.delete(key),
      setItem: (key: string, value: string) => {
        writes += 1;
        clock += writeMs;
        const others = [...stored].reduce((sum, [name, text]) => sum + (name === key ? 0 : text.length), otherChars);
        if (others + value.length > QUOTA) throw new DOMException("full", "QuotaExceededError");
        stored.set(key, value);
      },
    });
    const logging = await import("../../src/lib/logging.ts");
    const store = await import("../../src/webapp/log-store.ts");
    store.installLogStore();
    const log = logging.createLogger("persist-test");
    return {
      flush: () => vi.advanceTimersByTimeAsync(16),
      messages: () => JSON.parse(stored.get("currentLog") ?? "[]").map(({ message }: LogRecord) => message) as string[],
      stored,
      warn: (index: number) => log.warn(`line ${index} ${"x".repeat(1_000)}`),
      warnDetails: (details: Record<string, unknown>) => log.warn("odd details", details),
      writes: () => writes,
    };
  };

  it("keeps the newest lines when the log outgrows the storage", async () => {
    const { flush, messages, stored, warn } = await openStore();
    for (let index = 0; index < 8_000; index += 1) {
      warn(index);
      if (index % 500 === 499) await flush();
    }
    await flush();
    expect(messages().at(-1)).toMatch(/^line 7999 /);
    // Two sessions' logs and the settings share the storage.
    expect(stored.get("currentLog")?.length).toBeLessThan(QUOTA / 3);
    expect(messages().length).toBeGreaterThan(1_000);
  });

  it("makes room for the newest lines when something else fills the storage", async () => {
    const { flush, messages, warn } = await openStore({ otherChars: QUOTA - 400_000 });
    for (let index = 0; index < 1_000; index += 1) {
      warn(index);
      if (index % 100 === 99) await flush();
    }
    expect(messages().at(-1)).toMatch(/^line 999 /);
    expect(messages().length).toBeGreaterThan(100);
  });

  it("spends a small part of the time on writes, and still stores every line soon", async () => {
    const { flush, messages, warn, writes } = await openStore({ writeMs: 20 });
    // A second of frames with one new line each.
    for (let index = 0; index < 60; index += 1) {
      warn(index);
      await flush();
    }
    expect(writes()).toBeLessThan(10);
    await vi.advanceTimersByTimeAsync(250);
    expect(messages()).toHaveLength(60);
    window.dispatchEvent(new Event("pagehide"));
    expect(messages()).toHaveLength(60);
  });

  it("stores each frame's lines at once while writes are quick", async () => {
    const { flush, messages, warn } = await openStore();
    for (let index = 0; index < 5; index += 1) {
      warn(index);
      await flush();
      expect(messages()).toHaveLength(index + 1);
    }
  });

  it("keeps a line whose details cannot be stored, without them", async () => {
    const { flush, messages, warnDetails } = await openStore();
    expect(() => warnDetails({ size: 5n })).not.toThrow();
    await flush();
    expect(messages()).toEqual(["odd details"]);
  });
});

/**
 * Boot records (info, debug, trace) wait for the first idle moment so their
 * sanitize and sink work leaves the path to hydration; none may be lost.
 */
describe("log store boot deferral", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("keeps a boot info record out of the store until idle, then stores it once, in order", async () => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const logging = await import("../../src/lib/logging.ts");
    const store = await import("../../src/webapp/log-store.ts");
    logging.configureLogger({ level: "info" });
    store.installLogStore();
    const log = logging.createLogger("boot-test");
    log.info("early one");
    log.info("early two");
    expect(store.getLogEntries().map((entry) => entry.message)).toEqual([]);
    vi.advanceTimersByTime(2500);
    expect(store.getLogEntries().map((entry) => entry.message)).toEqual(["early one", "early two"]);
    log.info("after boot");
    expect(store.getLogEntries().at(-1)?.message).toBe("after boot");
    vi.unstubAllGlobals();
  });

  it("flushes queued boot records on pagehide and puts a warning after them", async () => {
    vi.resetModules();
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const logging = await import("../../src/lib/logging.ts");
    const store = await import("../../src/webapp/log-store.ts");
    logging.configureLogger({ level: "info" });
    store.installLogStore();
    const log = logging.createLogger("boot-test");
    log.info("queued");
    log.warn("immediate");
    expect(store.getLogEntries().map((entry) => entry.message)).toEqual(["queued", "immediate"]);
    log.info("queued again");
    window.dispatchEvent(new Event("pagehide"));
    expect(store.getLogEntries().at(-1)?.message).toBe("queued again");
    expect(
      JSON.parse(localStorage.getItem("currentLog") || "[]").map((entry: { message: string }) => entry.message),
    ).toEqual(["queued", "immediate", "queued again"]);
    vi.unstubAllGlobals();
  });

  it("delivers queued boot records as soon as a reader subscribes, then stops deferring", async () => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const logging = await import("../../src/lib/logging.ts");
    const store = await import("../../src/webapp/log-store.ts");
    logging.configureLogger({ level: "info" });
    store.installLogStore();
    const log = logging.createLogger("boot-test");
    log.info("before the dialog opens");
    expect(store.getLogEntries()).toEqual([]);
    const unsubscribe = store.subscribeLogEntries(() => undefined);
    expect(store.getLogEntries().map((entry) => entry.message)).toEqual(["before the dialog opens"]);
    log.info("while it is open");
    expect(store.getLogEntries().at(-1)?.message).toBe("while it is open");
    unsubscribe();
    vi.unstubAllGlobals();
  });

  it("puts a direct console line after the boot records queued before it, in the store and the console report", async () => {
    vi.resetModules();
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const logging = await import("../../src/lib/logging.ts");
    const store = await import("../../src/webapp/log-store.ts");
    logging.configureLogger({ level: "info" });
    store.installLogStore();
    window.ROM_WEAVER_CONSOLE_LOGS?.clear();
    const log = logging.createLogger("boot-test");
    log.info("queued first");
    console.log("direct line");
    expect(store.getLogEntries().map((entry) => entry.message)).toEqual(["queued first", "direct line"]);
    const reportLines = (window.ROM_WEAVER_CONSOLE_LOGS?.getReport().logs ?? []).map((record) => record.args.join(" "));
    expect(reportLines).toHaveLength(2);
    expect(reportLines[0]).toContain("boot-test: queued first");
    expect(reportLines[1]).toBe("direct line");
    vi.unstubAllGlobals();
  });

  it("lists queued boot records in a console report read before the idle flush, and clears them with the rest", async () => {
    vi.resetModules();
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const logging = await import("../../src/lib/logging.ts");
    const store = await import("../../src/webapp/log-store.ts");
    logging.configureLogger({ level: "info" });
    store.installLogStore();
    window.ROM_WEAVER_CONSOLE_LOGS?.clear();
    const log = logging.createLogger("boot-test");
    log.info("queued before the report");
    expect(window.ROM_WEAVER_CONSOLE_LOGS?.size()).toBe(1);
    const report = window.ROM_WEAVER_CONSOLE_LOGS?.getReport();
    expect(report?.logs.map((record) => record.args.join(" "))).toEqual([
      expect.stringContaining("boot-test: queued before the report"),
    ]);
    expect(report?.runtime.logCount).toBe(1);

    log.info("queued before the clear");
    window.ROM_WEAVER_CONSOLE_LOGS?.clear();
    console.log("after the clear");
    expect(window.ROM_WEAVER_CONSOLE_LOGS?.getReport().logs.map((record) => record.args.join(" "))).toEqual([
      "after the clear",
    ]);
    vi.unstubAllGlobals();
  });
});

describe("steps in the log", () => {
  const load = async () => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    localStorage.clear();
    const logging = await import("../../src/lib/logging.ts");
    const store = await import("../../src/webapp/log-store.ts");
    logging.configureLogger({ level: "info" });
    store.installLogStore();
    logging.flushDeferredLogs();
    return { logging, messages: () => store.getLogEntries().map((entry) => entry.message) };
  };
  const setHidden = (hidden: boolean) => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
    document.dispatchEvent(new Event("visibilitychange"));
  };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("logs a step that repeats once a minute, and again after another step", async () => {
    const { logging, messages } = await load();
    const save = () => logging.logStep("emulator", "stored the in-game save", { size: 32_768 });
    save();
    vi.advanceTimersByTime(59_000);
    save();
    expect(messages()).toEqual(["stored the in-game save"]);
    vi.advanceTimersByTime(1000);
    save();
    logging.logStep("page", "showing rom-emulator");
    save();
    expect(messages()).toEqual([
      "stored the in-game save",
      "stored the in-game save",
      "showing rom-emulator",
      "stored the in-game save",
    ]);
  });

  it("stores the log as the page is hidden, because a phone can end it without another event", async () => {
    const { logging, messages } = await load();
    logging.logStep("emulator", "started the game");
    setHidden(true);
    const stored = JSON.parse(localStorage.getItem("currentLog") ?? "[]") as { message: string }[];
    expect(stored.map(({ message }) => message)).toEqual(["started the game", "page hidden"]);
    setHidden(false);
    expect(messages().at(-1)).toBe("page shown again");
  });

  it("stores what a hidden page logs, although no frame comes", async () => {
    const { logging } = await load();
    await vi.runOnlyPendingTimersAsync();
    // A hidden page is given no frame.
    vi.stubGlobal("requestAnimationFrame", () => 0);
    // Leaves a frame pending from before the page was hidden.
    logging.logStep("run", "extract: running");
    setHidden(true);
    logging.logStep("run", "extract: failed");
    await vi.runOnlyPendingTimersAsync();
    expect(localStorage.getItem("currentLog")).toContain("extract: failed");
    setHidden(false);
  });
});
