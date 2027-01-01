/** What the player's frame tells the page about its start and its end. Runs the frame's real script. */
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";
import { createStartupWatchScript } from "../../src/public/react/components/emulator-startup-watch.ts";
import { createPlayerStatusScript } from "../../src/public/react/components/emulator-player-status-script.ts";

type Listener = (event?: unknown) => void;

const createFrame = (core = "nes") => {
  const messages: Record<string, unknown>[] = [];
  const listeners = new Map<string, Listener>();
  const events = new Map<string, Listener>();
  const page = { hidden: false, startButton: null as object | null };
  const video = { height: 224, width: 256 };
  const game = { frame: 1, givesState: true };
  const listen = (type: string, listener: Listener) => void listeners.set(type, listener);
  const window: Record<string, unknown> = {
    addEventListener: listen,
    parent: { postMessage: (message: Record<string, unknown>) => messages.push(message) },
  };
  runInNewContext(createPlayerStatusScript({ core, gameIdLiteral: '"game"' }), {
    clearInterval,
    document: {
      addEventListener: listen,
      get hidden() {
        return page.hidden;
      },
      querySelector: () => page.startButton,
    },
    setInterval,
    setTimeout,
    window,
  });
  const native = { setLoadingText: vi.fn(), startGameError: vi.fn(), toggleMainLoop: vi.fn() };
  const module: { onAbort?: () => void } = {};
  const emulator = {
    Module: undefined as typeof module | undefined,
    failedToStart: false,
    frontend: { setLoadingText: native.setLoadingText as (label: string | null, suffix?: string) => void },
    gameManager: {
      getFrameNum: () => game.frame,
      getState: () => {
        if (!game.givesState) throw new Error("no state");
        return new Uint8Array(4);
      },
      getVideoDimensions: (side: "height" | "width") => video[side],
      toggleMainLoop: native.toggleMainLoop,
    },
    on: (type: string, listener: Listener) => void events.set(type, listener),
    paused: false,
    startGameError: native.startGameError as (message: unknown, suffix?: string) => void,
  };
  const attach = () => {
    window.EJS_emulator = emulator;
  };
  const start = () => {
    emulator.Module = module;
    window.__romWeaverGameStarted = true;
    events.get("start")?.();
    vi.advanceTimersByTime(1000);
  };
  return {
    attach,
    emulator,
    emit: (type: string) => events.get(type)?.(),
    fire: (type: string) => listeners.get(type)?.({}),
    game,
    /** Kind and details of each message. */
    heard: () => messages.map(({ gameId: _id, source: _source, ...message }) => message),
    kinds: () => messages.map(({ kind }) => kind),
    messages,
    module,
    native,
    page,
    start,
    video,
    window,
  };
};

const startedGame = (core?: string) => {
  const frame = createFrame(core);
  frame.attach();
  frame.start();
  return frame;
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("a player that starts", () => {
  it("reports each step of the load once, and still lets EmulatorJS write its own text", () => {
    const frame = createFrame();
    expect(frame.messages).toEqual([
      { gameId: "game", kind: "player-progress", percent: undefined, source: "rom-weaver-emulator", step: "start" },
    ]);
    frame.attach();
    const { frontend } = frame.emulator;
    frontend.setLoadingText("Download Game Core");
    frontend.setLoadingText("Download Game Core", " 43%");
    frontend.setLoadingText("Download Game Core", " 43%");
    frontend.setLoadingText("Decompress Game Core", " 7%");
    frontend.setLoadingText(null, "Unpacking");
    frontend.setLoadingText("Download Game Data", " 1.50MB");
    expect(frame.heard().slice(1)).toEqual([
      { kind: "player-progress", percent: undefined, step: "download" },
      { kind: "player-progress", percent: 43, step: "download" },
      { kind: "player-progress", percent: 7, step: "unpack" },
      { kind: "player-progress", percent: undefined, step: "start" },
    ]);
    expect(frame.native.setLoadingText).toHaveBeenCalledTimes(6);
    frame.start();
    frontend.setLoadingText("Download Game Core", " 50%");
    expect(frame.kinds().at(-1)).toBe("player-running");
  });

  it("asks for a tap only while EmulatorJS's start button is still there", () => {
    const starting = createFrame();
    starting.attach();
    starting.emit("ready");
    vi.advanceTimersByTime(10);
    expect(starting.kinds()).not.toContain("player-waiting");

    const waiting = createFrame();
    waiting.page.startButton = {};
    waiting.attach();
    waiting.emit("ready");
    vi.advanceTimersByTime(10);
    expect(waiting.kinds()).toContain("player-waiting");
  });
});

describe("a player that does not start", () => {
  it.each([
    ["Error downloading core", "download"],
    ["Network Error", "download"],
    ["Outdated graphics driver", "start"],
    [["Error for site owner", "Check console"], "start"],
    ["Failed to start game", "start"],
  ])("gives the reason for %j", (message, reason) => {
    const frame = createFrame();
    frame.attach();
    frame.emulator.startGameError(message, " (core.data)");
    frame.emulator.startGameError("Network Error");
    expect(frame.heard().slice(1)).toEqual([{ kind: "player-failed", reason }]);
    expect(frame.native.startGameError).toHaveBeenCalledWith(message, " (core.data)");
  });

  it("blames the game once the core has been handed it", () => {
    const frame = createFrame("gba");
    frame.attach();
    frame.emulator.Module = {};
    frame.emulator.startGameError("Failed to start game");
    expect(frame.heard().at(-1)).toEqual({ kind: "player-failed", reason: "game" });
  });

  it("does not ask for another try when the core refused the game", () => {
    const frame = createFrame();
    frame.attach();
    frame.window.__romWeaverGameRefused = true;
    frame.emulator.startGameError("Failed to start game");
    expect(frame.heard().at(-1)).toEqual({ kind: "player-failed", reason: "game", refused: true });
  });

  it("reports a file of the core that EmulatorJS only mentions in its loading text", () => {
    const frame = createFrame();
    frame.attach();
    frame.emulator.frontend.setLoadingText("Network Error");
    expect(frame.heard().at(-1)).toEqual({ kind: "player-failed", reason: "download" });
  });

  it("reports a player that failed before the page could watch it", () => {
    const frame = createFrame();
    frame.emulator.failedToStart = true;
    frame.attach();
    expect(frame.heard().at(-1)).toEqual({ kind: "player-failed", reason: "start" });
  });

  it("finds a refused game behind RetroArch's own menu, and stops that menu", () => {
    const frame = createFrame();
    frame.video.width = 320;
    frame.video.height = 240;
    frame.game.givesState = false;
    frame.attach();
    frame.start();
    expect(frame.heard().slice(1)).toEqual([{ kind: "player-failed", reason: "game", refused: true }]);
    expect(frame.native.toggleMainLoop).toHaveBeenCalledExactlyOnceWith(0);
    // Stop closes a game that does not run.
    expect(frame.window.__romWeaverGameStarted).toBe(false);
  });

  it.each([
    ["a 320x240 game that gives a state", "nes", 320, true],
    ["a game with no state yet but its own picture size", "nes", 256, false],
    ["a system whose games can start without a state", "psx", 320, false],
  ])("takes %s for a running one", (_name, core, width, givesState) => {
    const frame = createFrame(core);
    frame.video.width = width;
    frame.video.height = 240;
    frame.game.givesState = givesState;
    frame.attach();
    frame.start();
    expect(frame.kinds().slice(1)).toEqual(["player-running"]);
  });
});

describe("a game that stops working", () => {
  it.each(["error", "unhandledrejection", "webglcontextlost"])("is reported once after %s", (type) => {
    const frame = startedGame();
    frame.fire(type);
    vi.advanceTimersByTime(1000);
    expect(frame.kinds()).not.toContain("player-crashed");
    frame.fire(type);
    vi.advanceTimersByTime(60_000);
    expect(frame.kinds().filter((kind) => kind === "player-crashed")).toHaveLength(1);
    expect(frame.window.__romWeaverGameStarted).toBe(false);
  });

  it("is reported when the core aborts, with the core's problems for the log", () => {
    const frame = startedGame();
    const reportProblems = vi.fn();
    frame.window.__romWeaverReportCoreProblems = reportProblems;
    frame.module.onAbort?.();
    vi.advanceTimersByTime(5000);
    expect(frame.kinds().at(-1)).toBe("player-crashed");
    expect(reportProblems).toHaveBeenCalledOnce();
  });

  it("is reported when the game stops after an error that the core can survive", () => {
    const frame = startedGame("3ds");
    (frame.window.__romWeaverCheckCrash as () => void)();
    vi.advanceTimersByTime(10_000);
    expect(frame.kinds().at(-1)).toBe("player-crashed");
  });

  it("is not reported while the game goes on, or before it has started", () => {
    const early = createFrame();
    early.attach();
    early.fire("error");
    vi.advanceTimersByTime(5000);
    expect(early.kinds()).not.toContain("player-crashed");

    const frame = startedGame();
    frame.fire("error");
    vi.advanceTimersByTime(700);
    frame.game.frame += 1;
    vi.advanceTimersByTime(60_000);
    expect(frame.kinds()).not.toContain("player-crashed");
  });

  it("waits for a paused or hidden game to go on before it decides", () => {
    const frame = startedGame();
    frame.emulator.paused = true;
    frame.fire("webglcontextlost");
    vi.advanceTimersByTime(60_000);
    frame.emulator.paused = false;
    frame.page.hidden = true;
    vi.advanceTimersByTime(60_000);
    expect(frame.kinds()).not.toContain("player-crashed");
    frame.page.hidden = false;
    vi.advanceTimersByTime(5000);
    expect(frame.kinds().at(-1)).toBe("player-crashed");
  });
});

it("stops the startup watch once the player has ended", () => {
  const frame = createFrame();
  frame.attach();
  runInNewContext(createStartupWatchScript("game"), {
    clearInterval,
    document: { hidden: false, querySelector: () => ({ textContent: "Loading" }) },
    setInterval,
    window: frame.window,
  });
  vi.advanceTimersByTime(2000);
  frame.emulator.startGameError("Failed to start game");
  vi.advanceTimersByTime(200_000);
  expect(frame.kinds().filter((kind) => kind !== "player-progress")).toEqual(["player-failed"]);
});

it("is left out of the boot check, which reads EmulatorJS's own state", () => {
  const build = (headless: boolean) =>
    createEmulatorDocument("/data/", "blob:game", "game.nes", "nes", { headless, saveId: "game" });
  expect(build(false)).toContain("player-progress");
  expect(build(false).indexOf("player-progress")).toBeLessThan(build(false).indexOf('loader.js"></script>'));
  expect(build(true)).not.toContain("player-progress");
});
