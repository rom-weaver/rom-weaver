import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";
import { createPlayerControlsScript } from "../../src/public/react/components/emulator-player-controls.ts";
import { VB_RIGHT_DPAD_REMAP } from "../../src/public/react/emulator-pad-layouts.ts";
import { padShown } from "../../src/public/react/emulator-pad-preferences.ts";

type Message = Record<string, unknown>;

/** Runs the frame script against a fake EmulatorJS with a running two-disc game. */
const startControls = ({
  canStop = true,
  inputRemap,
  packsStopState = false,
  canvas = { height: 480, width: 640 },
  settings = {} as Record<string, string>,
}: {
  canStop?: boolean;
  inputRemap?: Readonly<Record<number, number>>;
  packsStopState?: boolean;
  canvas?: { height: number; width: number };
  settings?: Record<string, string>;
} = {}) => {
  const drawImage = vi.fn();
  let drawsFrames = true;
  const posted: Message[] = [];
  let receive: ((event: { data: Message; source: unknown }) => unknown) | undefined;
  const memory = new Set<string>();
  let disc = 0;
  let pointerMoved: ((event: Record<string, unknown>) => void) | undefined;
  let now = 0;
  const gameManager = {
    FS: { analyzePath: (path: string) => ({ exists: memory.has(path) }) },
    getCurrentDisk: () => disc,
    getDiskCount: () => 2,
    getState: () => new Uint8Array([1, 2]),
    getVideoDimensions: () => 4 / 3,
    quickLoad: vi.fn(),
    quickSave: vi.fn((slot: string) => {
      memory.add(`/${slot}-quick.state`);
      return true;
    }),
    setCurrentDisk: vi.fn((next: number) => {
      disc = next;
    }),
    simulateInput: vi.fn(),
    supportsStates: () => true,
    toggleMainLoop: vi.fn(),
    toggleSlowMotion: vi.fn(),
  };
  const emulator = {
    capture: { photo: { format: "png", source: "canvas", upscale: 1 } },
    frontend: {
      canvas,
      elements: {
        menu: { classList: { add: vi.fn(), contains: () => false, remove: vi.fn() } },
        parent: { focus: vi.fn() },
      },
      menu: { close: vi.fn(), open: vi.fn() },
      settingsMenuOpen: false,
    },
    gameManager,
    getSettingValue: (name: string) => settings[name] ?? null,
    pause: vi.fn(),
    takeScreenshot: () => Promise.resolve({ format: "png", screenshot: new Uint8Array([9]) }),
    volume: 0.5,
  };
  const parent = { postMessage: (message: Message) => posted.push(message) };
  const window: Record<string, unknown> = {
    addEventListener: (kind: string, listener: typeof receive) => {
      if (kind === "message") receive = listener;
      if (kind === "pointermove") pointerMoved = listener as unknown as typeof pointerMoved;
    },
    __romWeaverCanStop: () => canStop,
    parent,
  };
  runInNewContext(
    createPlayerControlsScript({
      gameIdLiteral: '"game"',
      gameLabelLiteral: '"Game"',
      inputRemap,
      showSaveInterval: false,
      packsStopState,
    }),
    {
      clearTimeout,
      CompressionStream,
      console,
      Response,
      document: {
        createElement: () => ({
          getContext: () => ({ drawImage }),
          toBlob: (done: (blob: unknown) => void) =>
            done({ arrayBuffer: () => Promise.resolve(new Uint8Array([9]).buffer) }),
        }),
        documentElement: { classList: { add: vi.fn(), toggle: vi.fn() } },
      },
      requestAnimationFrame: (draw: () => void) => {
        if (drawsFrames) draw();
      },
      setInterval: () => 0,
      performance: { now: () => now },
      setTimeout,
      window,
    },
  );
  const originalQuickLoad = gameManager.quickLoad;
  const originalSimulateInput = gameManager.simulateInput;
  (window.__romWeaverStartControls as (player: unknown) => void)(emulator);
  const send = async (data: Message, source: unknown = parent) => {
    await receive?.({ data: { gameId: "game", source: "rom-weaver-emulator", ...data }, source });
  };
  const command = (name: string, value?: unknown) =>
    send({ command: name, focus: true, kind: "player-command", value });
  /** A pointer moves over the frame, `ms` after the last one. */
  const move = (ms: number, movementY: number, pointerType = "mouse") => {
    now += ms;
    pointerMoved?.({ movementY, pointerType });
  };
  const stopState = () =>
    (
      window.__romWeaverTakeStopState as () => { data: Uint8Array; thumbnail: Promise<Uint8Array | undefined> } | null
    )();
  const packStopState = () => (window.__romWeaverPackStopState as () => { data: Promise<Uint8Array> } | null)();
  const holdFrames = () => {
    drawsFrames = false;
  };
  const player = {
    command,
    drawImage,
    emulator,
    gameManager,
    holdFrames,
    move,
    originalQuickLoad,
    originalSimulateInput,
    posted,
    send,
  };
  return { ...player, packStopState, stopState };
};

afterEach(() => vi.useRealTimers());

describe("player controls frame script", () => {
  it("reports the running game and hands focus back after a command", async () => {
    const player = startControls();
    expect(player.posted[0]).toMatchObject({ kind: "player-state", state: { canSaveState: true, discCount: 2 } });
    await player.command("disc", 1);
    expect(player.gameManager.setCurrentDisk).toHaveBeenCalledWith(1);
    expect(player.emulator.frontend.elements.parent.focus).toHaveBeenCalled();
    expect(player.posted.at(-1)).toMatchObject({ state: { disc: 1 } });
  });

  it("says that a core has no speed controls when it hides the fast forward setting", async () => {
    const player = startControls();
    expect(player.posted[0]).toMatchObject({ state: { canChangeSpeed: true } });
    Object.assign(player.emulator, { config: { hideSettings: ["fastForward"] } });
    await player.command("menu-data");
    expect(player.posted.at(-1)).toMatchObject({ state: { canChangeSpeed: false } });
  });

  it("ignores commands that do not come from the app page", async () => {
    const player = startControls();
    await player.send({ command: "pause", kind: "player-command" }, {});
    await player.send({ command: "constructor", kind: "player-command" });
    expect(player.emulator.pause).not.toHaveBeenCalled();
  });

  it("stores a hotkey state in the app's slot and loads it from there", async () => {
    const player = startControls();
    (player.gameManager.quickSave as (slot: string) => boolean)("3");
    await vi.waitFor(() => expect(player.posted.some((message) => message.kind === "save-state")).toBe(true));
    expect(player.posted.at(-1)).toMatchObject({ gameLabel: "Game", slot: 3 });
    // The script runs in a vm, whose arrays are not instances of this realm.
    expect(Array.from(player.posted.at(-1)?.thumbnail as Uint8Array)).toEqual([9]);
    (player.gameManager.quickLoad as (slot: string) => void)("3");
    expect(player.posted.at(-1)).toMatchObject({ kind: "request-load-state", slot: 3 });
  });

  it("falls back to the state in memory when the app holds none", async () => {
    const player = startControls();
    (player.gameManager.quickSave as (slot: string) => boolean)("2");
    await player.send({ data: null, kind: "load-state", slot: 2 });
    await player.send({ data: null, kind: "load-state", slot: 4 });
    expect(player.originalQuickLoad).toHaveBeenCalledTimes(1);
    expect(player.originalQuickLoad).toHaveBeenCalledWith(2);
  });

  it("answers Stop with the state at once, and with its picture when that arrives", async () => {
    const player = startControls();
    const stopped = player.stopState();
    // The script runs in a vm, whose arrays are not instances of this realm.
    expect(Array.from(stopped?.data ?? [])).toEqual([1, 2]);
    expect(Array.from((await stopped?.thumbnail) as Uint8Array)).toEqual([9]);
  });

  it.each([
    ["a tall touch canvas, which holds the game at the top", 400, 900, [0, 0, 400, 300]],
    ["a wide canvas, which holds it in the middle", 1000, 600, [100, 0, 800, 600]],
    ["a canvas in the game's shape", 640, 480, [0, 0, 640, 480]],
  ])("cuts a save's picture out of %s", async (_shape, width, height, [left, top, gameWidth, gameHeight]) => {
    const player = startControls({ canvas: { height, width } });
    await player.stopState()?.thumbnail;
    expect(player.drawImage.mock.calls[0]?.slice(1, 5)).toEqual([left, top, gameWidth, gameHeight]);
  });

  it.each([
    ["the configured canvas source", {} as Record<string, string>, [0, 0, 400, 300, 0, 0, 400, 300]],
    ["a chosen size", { screenshotUpscale: "2" }, [0, 0, 400, 300, 0, 0, 800, 600]],
  ])("makes a screenshot of exactly the game's picture, from %s", async (_from, settings, drawn) => {
    const player = startControls({ canvas: { height: 900, width: 400 }, settings });
    await player.command("screenshot");
    expect(player.drawImage.mock.calls.at(-1)?.slice(1)).toEqual(drawn);
  });

  it.each([
    ["runs a paused game only while the core takes its picture", true, [[1], [0]]],
    ["leaves a running game alone while the core takes its picture", false, []],
  ])("%s", async (_what, paused, loops) => {
    const player = startControls({ settings: { screenshotSource: "retroarch" } });
    Object.assign(player.emulator, { paused });
    await player.command("screenshot");
    expect(player.gameManager.toggleMainLoop.mock.calls).toEqual(loops);
  });

  it("pauses the game again when the core never takes its picture", async () => {
    vi.useFakeTimers();
    const player = startControls({ settings: { screenshotSource: "retroarch" } });
    Object.assign(player.emulator, { paused: true, takeScreenshot: () => new Promise(() => undefined) });
    const taken = player.command("screenshot");
    await vi.advanceTimersByTimeAsync(2000);
    await taken;
    expect(player.gameManager.toggleMainLoop.mock.calls).toEqual([[1], [0]]);
    expect(player.posted.filter((message) => message.kind === "screenshot")).toEqual([]);
  });

  it("uses a size that the visitor chose while the menu was open", async () => {
    const settings: Record<string, string> = {};
    const player = startControls({ canvas: { height: 300, width: 400 }, settings });
    await player.command("menu-open");
    settings.screenshotUpscale = "2";
    await player.command("screenshot");
    expect(player.drawImage.mock.calls.at(-1)?.slice(1)).toEqual([0, 0, 400, 300, 0, 0, 800, 600]);
  });

  it("leaves a screenshot to EmulatorJS when the visitor chose the core's own picture", async () => {
    const player = startControls({ settings: { screenshotSource: "retroarch" } });
    const own = vi.spyOn(player.emulator, "takeScreenshot");
    await player.command("screenshot");
    // No arguments, which would take the place of the visitor's choices.
    expect(own).toHaveBeenCalledWith();
    expect(player.drawImage).not.toHaveBeenCalled();
  });

  it("gives up on the stop state's picture after two seconds", async () => {
    vi.useFakeTimers();
    const player = startControls();
    // A frame that never comes, as in a hidden page.
    player.holdFrames();
    let picture: unknown = "waiting";
    void player.stopState()?.thumbnail.then((found) => {
      picture = found;
    });
    await vi.advanceTimersByTimeAsync(1999);
    expect(picture).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1);
    expect(picture).toBeUndefined();
  });

  it("takes no stop state while the bridge refuses one, or from a core without states", () => {
    expect(startControls({ canStop: false }).stopState()).toBeNull();
    const player = startControls();
    player.gameManager.supportsStates = () => false;
    expect(player.stopState()).toBeNull();
  });

  it("compresses the stop state of a core whose state is too large to keep", async () => {
    const player = startControls({ packsStopState: true });
    const getState = vi.spyOn(player.gameManager, "getState");
    // Nine megabytes, so it goes through in several parts.
    const size = 9 * 1024 * 1024;
    const memory = new Uint8Array(size + 16).map((_, index) => index % 251);
    const _free = vi.fn();
    Object.assign(player.gameManager, {
      Module: { HEAPU8: memory, UTF8ToString: () => `${size}|8|1`, _free, _save_state_info: () => 1 },
    });
    expect(player.stopState()).toBeNull();
    const packed = await player.packStopState()?.data;
    const state = new Blob([packed as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("gzip"));
    expect(new Uint8Array(await new Response(state).arrayBuffer())).toEqual(memory.slice(8, 8 + size));
    expect(_free).toHaveBeenCalledWith(8);
    expect(getState).not.toHaveBeenCalled();
  });

  it("turns slow motion on and off, and reports it", async () => {
    const player = startControls();
    await player.command("slow-motion", true);
    expect(player.gameManager.toggleSlowMotion).toHaveBeenLastCalledWith(1);
    expect(player.posted.at(-1)).toMatchObject({ state: { slowMotion: true, slowMotionRatio: "3.0" } });
    await player.command("slow-motion", false);
    expect(player.gameManager.toggleSlowMotion).toHaveBeenLastCalledWith(0);
    expect(player.posted.at(-1)).toMatchObject({ state: { slowMotion: false } });
  });

  it.each([
    ["downward", [true, false]],
    ["anywhere", [true, true]],
  ])("reports mouse movement at most four times a second with the %s mouse trigger", (behavior, reveals) => {
    const player = startControls({ settings: { menubarBehavior: behavior } });
    player.move(1000, 3);
    player.move(100, 3);
    player.move(100, 3, "touch");
    player.move(100, -3);
    const messages = player.posted.filter((message) => message.kind === "player-activity");
    expect(messages.map((message) => message.reveals)).toEqual(reveals);
  });

  it("is left out of the headless boot check, which also keeps EmulatorJS's buttons as they are", () => {
    const player = createEmulatorDocument("/data/", "blob:game", "game.nes", "nes");
    const headless = createEmulatorDocument("/data/", "blob:game", "game.nes", "nes", { headless: true });
    expect(player).toContain("saveState: false");
    expect(player).toContain("__romWeaverStartControls");
    expect(headless).not.toContain("saveState: false");
    expect(headless).not.toContain("__romWeaverStartControls");
    expect(headless).not.toContain("rw-native-controls");
  });

  it("shows the on-screen pad on a touch screen with no gamepad, whatever its user agent says", () => {
    expect(padShown("auto", { gamepad: false, touch: true })).toBe(true);
    expect(padShown("auto", { gamepad: false, touch: false })).toBe(false);
    expect(padShown("auto", { gamepad: true, touch: true })).toBe(false);
    expect(padShown("on", { gamepad: true, touch: false })).toBe(true);
    expect(padShown("off", { gamepad: false, touch: true })).toBe(false);
    // EmulatorJS's own pad stays hidden, so there is never a second one.
    const player = createEmulatorDocument("/data/", "blob:game", "game.nes", "nes");
    expect(player).toContain(".ejs_virtualGamepad_parent{display:none!important}");
  });

  it("remaps Virtual Boy Right D-Pad inputs to Beetle VB's digital inputs and pad lights", async () => {
    const player = startControls({ inputRemap: VB_RIGHT_DPAD_REMAP });
    await player.command("pad-watch", true);
    player.gameManager.simulateInput(0, 19, 32767);
    player.gameManager.simulateInput(0, 19, 0);
    player.gameManager.simulateInput(0, 4, 1);
    expect(player.originalSimulateInput.mock.calls).toEqual([
      [0, 12, 1],
      [0, 12, 0],
      [0, 4, 1],
    ]);
    expect(player.posted.filter((message) => message.kind === "pad-lights").map((message) => message.inputs)).toEqual([
      [12],
      [],
      [4],
    ]);
    const vbDocument = createEmulatorDocument("/data/", "blob:game", "game.vb", "vb");
    expect(vbDocument).toContain(JSON.stringify(VB_RIGHT_DPAD_REMAP));
    expect(createEmulatorDocument("/data/", "blob:game", "game.nes", "nes")).not.toContain(
      JSON.stringify(VB_RIGHT_DPAD_REMAP),
    );
  });
});
