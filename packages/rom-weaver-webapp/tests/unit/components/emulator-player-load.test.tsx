// @vitest-environment happy-dom
/** EmulatorJS itself failing to load. Covers the real frame script and what the Emulator page says about it. */
import { runInNewContext } from "node:vm";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureLogger } from "../../../src/lib/logging.ts";
import { createEmulatorDocument } from "../../../src/public/react/components/emulator-document.ts";
import { addEntry, disposeEntry, getEmulatorSessionState } from "../../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import type { LogRecord } from "../../../src/types/logging.ts";

vi.mock("../../../src/public/react/emulator-game-urls.ts", () => ({
  createEmulatorGameUrl: () => "blob:game",
  revokeEmulatorGameUrl: () => undefined,
}));
vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/storage/browser/emulator-saves.ts")>()),
  readPendingTestSaves: async () => [],
}));

const SHA1 = "a".repeat(40);
const FAILED = "The emulator could not be loaded.";
const SLOW = "The emulator is taking a long time to load.";

/** Runs the script of a player's frame that watches the load. Collects what it tells the page. */
const watchLoad = (html = createEmulatorDocument("/emulatorjs/data/", "blob:game", SHA1, "nes", { saveId: SHA1 })) => {
  const start = html.lastIndexOf("(() => {", html.indexOf("'player-load-failed'"));
  // `loader.js` itself comes after it.
  expect(html.indexOf('src="/emulatorjs/data/loader.js"')).toBeGreaterThan(start);
  const messages: { gameId: string; kind: string; source: string }[] = [];
  const files: unknown[] = [];
  let onError: ((event: unknown) => void) | undefined;
  let onRejection: ((event: unknown) => void) | undefined;
  const window: Record<string, unknown> = {
    addEventListener: (type: string, listener: typeof onError) => {
      if (type === "error") onError = listener;
      if (type === "unhandledrejection") onRejection = listener;
    },
    parent: { postMessage: (message: (typeof messages)[number]) => messages.push(message) },
  };
  const frameConsole = { error: vi.fn() };
  runInNewContext(html.slice(start, html.indexOf("</script>", start)), {
    clearInterval,
    console: frameConsole,
    performance: { getEntriesByType: () => files },
    setInterval,
    window,
  });
  return {
    console: frameConsole,
    error: (event: unknown) => onError?.(event),
    files,
    kinds: () => messages.map(({ kind }) => kind),
    messages,
    reject: (reason: unknown) => onRejection?.({ reason }),
    window,
  };
};

describe("the frame of a player whose files do not load", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it.each([
    ["loader.js does not arrive", { target: { src: "https://app.test/emulatorjs/data/loader.js" } }],
    ["loader.js cannot run", { filename: "https://app.test/emulatorjs/data/loader.js", target: {} }],
  ])("reports it once when %s", (_name, event) => {
    const frame = watchLoad();
    frame.error({ target: { src: "https://app.test/other.js" } });
    expect(frame.kinds()).toEqual([]);
    frame.error(event);
    frame.error(event);
    expect(frame.messages).toEqual([{ gameId: SHA1, kind: "player-load-failed", source: "rom-weaver-emulator" }]);
    vi.advanceTimersByTime(600_000);
    expect(frame.messages).toHaveLength(1);
  });

  it("reports it when EmulatorJS gives up on its own file, and still prints that", () => {
    const frame = watchLoad();
    // EmulatorJS then tries its unminified file, so this one is not the end.
    frame.console.error("Failed to load emulator.min.js");
    expect(frame.kinds()).toEqual([]);
    frame.console.error("EmulatorJS failed to load. Check for missing files.");
    expect(frame.kinds()).toEqual(["player-load-failed"]);
  });

  it("reports it when loader.js stops halfway, as one from an older version does", () => {
    const frame = watchLoad();
    const at = (file: string) => ({ stack: `ReferenceError: no EmulatorJS\n    at https://app.test/${file}` });
    frame.reject(undefined);
    frame.reject(at("other.js:1:1"));
    expect(frame.kinds()).toEqual([]);
    frame.reject(at("emulatorjs/data/loader.js:150:31"));
    expect(frame.kinds()).toEqual(["player-load-failed"]);
  });

  it("stays quiet once the player is there, which shows its own errors", () => {
    const frame = watchLoad();
    frame.window.EJS_emulator = {};
    frame.error({ target: { src: "https://app.test/emulatorjs/data/loader.js" } });
    frame.reject({ stack: "Error\n    at https://app.test/emulatorjs/data/loader.js:150:31" });
    vi.advanceTimersByTime(600_000);
    expect(frame.kinds()).toEqual([]);
  });

  it("only says that a stalled load is slow, not while files still arrive, and takes it back", () => {
    const frame = watchLoad();
    for (let file = 0; file < 3; file += 1) {
      vi.advanceTimersByTime(100_000);
      frame.files.push({});
    }
    expect(frame.kinds()).toEqual([]);
    vi.advanceTimersByTime(300_000);
    expect(frame.kinds()).toEqual(["player-load-slow"]);
    frame.window.EJS_emulator = {};
    vi.advanceTimersByTime(300_000);
    expect(frame.kinds()).toEqual(["player-load-slow", "player-loaded"]);
  });

  it("is not watched by a boot check, which has its own time limit", () => {
    const html = createEmulatorDocument("/emulatorjs/data/", "blob:game", SHA1, "nes", { headless: true });
    expect(html).not.toContain("player-load-failed");
  });
});

describe("the Emulator page", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
    Object.assign(Reflect.get(window, "happyDOM").settings, { handleDisabledFileLoadingAsSuccess: true });
  });
  afterEach(() => {
    cleanup();
    for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
    vi.restoreAllMocks();
    configureLogger({ sink: null });
  });
  const load = (id: string, core = "nes") =>
    act(async () =>
      addEntry({
        blob: new Blob(["game"]),
        checksum: SHA1,
        core,
        fileName: `${id}.nes`,
        id,
        sizeBytes: 4,
        source: "local",
      }),
    );
  const tell = async (name: string, kind: string, source?: Window) => {
    const frame = (await screen.findByTitle(`EmulatorJS test for ${name}.nes`)) as HTMLIFrameElement;
    const data = { gameId: SHA1, kind, source: "rom-weaver-emulator" };
    const event = new MessageEvent("message", { data, source: source ?? frame.contentWindow });
    act(() => void window.dispatchEvent(event));
    return frame;
  };

  it("says that the emulator could not load until another game replaces it", async () => {
    render(
      <RomWeaverSettingsProvider settings={{}}>
        <EmulatorTestView />
      </RomWeaverSettingsProvider>,
    );
    await load("one");
    await tell("one", "player-load-failed", window);
    expect(screen.queryByText(FAILED)).toBeNull();
    // The page starts it twice more by itself before it gives up.
    for (let retry = 1; retry <= 2; retry += 1) {
      const failed = await tell("one", "player-load-failed");
      expect(screen.queryByText(FAILED)).toBeNull();
      await waitFor(() => expect(failed.isConnected).toBe(false));
    }
    await tell("one", "player-load-failed");
    expect(screen.getByText(FAILED)).toBeTruthy();
    await load("two");
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it("keeps a slow player running, and drops the notice once it has loaded", async () => {
    render(
      <RomWeaverSettingsProvider settings={{}}>
        <EmulatorTestView />
      </RomWeaverSettingsProvider>,
    );
    await load("one");
    const frame = await tell("one", "player-load-slow");
    expect(screen.getByText(SLOW)).toBeTruthy();
    expect(frame.isConnected).toBe(true);
    await tell("one", "player-loaded");
    expect(screen.queryByText(SLOW)).toBeNull();
    expect(frame.isConnected).toBe(true);
  });

  it("logs a failed load, and an error that repeats only once", async () => {
    const records: LogRecord[] = [];
    configureLogger({ sink: (record) => records.push(record) });
    render(
      <RomWeaverSettingsProvider settings={{}}>
        <EmulatorTestView />
      </RomWeaverSettingsProvider>,
    );
    await load("one");
    await tell("one", "player-load-failed");
    await tell("one", "core-error");
    await tell("one", "core-error");
    const logged = records.filter(({ namespace }) => namespace === "emulator").map(({ message }) => message);
    expect(logged).toEqual(["the player could not load its files", "The emulator could not start this game."]);
  });

  it.each([
    ["another core's game replaces it", () => load("two", "gba")],
    ["it is closed", async () => act(async () => disposeEntry("one"))],
  ])("does not log a failed load again when %s", async (_name, leave) => {
    const records: LogRecord[] = [];
    configureLogger({ sink: (record) => records.push(record) });
    render(
      <RomWeaverSettingsProvider settings={{}}>
        <EmulatorTestView />
      </RomWeaverSettingsProvider>,
    );
    await load("one");
    await tell("one", "player-load-failed");
    await leave();
    expect(screen.queryByText(FAILED)).toBeNull();
    const logged = records.filter(({ namespace }) => namespace === "emulator").map(({ message }) => message);
    expect(logged).toEqual(["the player could not load its files"]);
  });
});
