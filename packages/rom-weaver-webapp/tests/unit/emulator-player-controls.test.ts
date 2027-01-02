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
  const changeSettingOption = vi.fn();
  const dropTitle = { remove: vi.fn() };
  const showNativeMessage = vi.fn();
  const emulator = {
    Module: undefined as
      | { AL?: { currentCtx?: { sources?: Record<string, { gain?: { gain?: { value: number } } }> } } }
      | undefined,
    capture: { photo: { format: "png", source: "canvas", upscale: 1 } },
    cheatChanged: vi.fn(),
    cheats: [] as Record<string, unknown>[],
    controls: { 0: { 8: { value: 90, value2: "BUTTON_1" } } } as Record<
      number,
      Record<number, { autofire?: boolean; value?: number | string; value2?: string }>
    >,
    defaultControllers: {
      0: {
        8: { value: 90, value2: "BUTTON_1" },
        9: { value: 67, value2: "BUTTON_3" },
      },
    },
    frontend: {
      canvas,
      changeSettingOption,
      checkGamepadInputs: vi.fn(),
      clearRemapTarget: vi.fn(),
      displayMessage: showNativeMessage as (text: string, time?: number, suffix?: string, type?: string) => void,
      elements: {
        menu: { classList: { add: vi.fn(), contains: () => false, remove: vi.fn() } },
        parent: { focus: vi.fn() },
        statePopupPanel: { parentElement: { querySelector: (tag: string) => (tag === "h4" ? dropTitle : null) } },
      },
      gamepadLabels: [] as unknown[],
      gamepadSelection: ["", "", "", ""],
      isRemapping: () => false,
      menu: { close: vi.fn(), open: vi.fn() },
      settingsMenuOpen: false,
      updateCheatUI: vi.fn(),
      updateGamepadLabels: vi.fn(),
    },
    gameManager,
    getSettingValue: (name: string) => settings[name] ?? null,
    muted: false,
    pause: vi.fn(),
    saveSettings: vi.fn(),
    setVolume: vi.fn((value: number) => {
      emulator.muted = value === 0;
    }),
    setupKeys: vi.fn(),
    started: true,
    takeScreenshot: () => Promise.resolve({ format: "png", screenshot: new Uint8Array([9]) }),
    volume: 0.5,
  };
  emulator.setupKeys.mockImplementation(() => {
    for (const player of [0, 1, 2, 3]) {
      expect(emulator.controls[player]).toBeTypeOf("object");
      expect(emulator.controls[player]).not.toBeNull();
    }
  });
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
  const originalQuickSave = gameManager.quickSave;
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
  const packStopState = (isWanted?: () => boolean) =>
    (window.__romWeaverPackStopState as (isWanted?: () => boolean) => { data: Promise<Uint8Array> } | null)(isWanted);
  const holdFrames = () => {
    drawsFrames = false;
  };
  const player = {
    command,
    drawImage,
    dropTitle,
    emulator,
    gameManager,
    holdFrames,
    move,
    originalQuickLoad,
    originalQuickSave,
    originalSimulateInput,
    posted,
    send,
    showNativeMessage,
  };
  const settingsChanges = () =>
    posted
      .filter((message) => message.kind === "settings-changed")
      .map((message) => message.change as Record<string, unknown>);
  return { ...player, packStopState, changeSettingOption, settingsChanges, stopState, window };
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
    expect(player.posted.at(-1)).toMatchObject({ state: { canRewind: true } });
    Object.assign(player.emulator, { config: { hideSettings: ["rewindEnabled"] } });
    await player.command("menu-data");
    expect(player.posted.at(-1)).toMatchObject({ state: { canRewind: false } });
  });

  it.each([
    { api: "the MediaRecorder stand-in", value: { isTypeSupported: () => false }, calls: 0 },
    { api: "MediaRecorder", value: vi.fn(), calls: 1 },
  ])("records only where the browser can, with $api", async ({ value, calls }) => {
    const player = startControls();
    const screenRecord = vi.fn();
    Object.assign(player.emulator, { screenRecord });
    player.window.MediaRecorder = value;
    await player.command("record", true);
    expect(screenRecord).toHaveBeenCalledTimes(calls);
    await player.command("menu-data");
    const states = player.posted.filter((message) => message.kind === "player-state");
    expect(states.at(-1)).toMatchObject({ state: { canRecord: calls === 1 } });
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

  it.each([
    ["a stored state", { data: new Uint8Array([1]), held: false }, "slot-loaded"],
    ["a state that only the game holds", { data: null, held: true }, "slot-loaded"],
    ["an empty slot", { data: null, held: false }, "slot-empty"],
  ])("tells the page what the load hotkey found: %s", async (_name, { data, held }, kind) => {
    const player = startControls();
    if (held) (player.gameManager.quickSave as (slot: string) => boolean)("2");
    (player.gameManager.quickLoad as (slot: string) => void)("2");
    await player.send({ data, kind: "load-state", slot: 2 });
    const answers = () => player.posted.filter((message) => String(message.kind).startsWith("slot-"));
    expect(answers()).toEqual([expect.objectContaining({ kind, slot: 2 })]);
    // The app's own Load button sends no slot message.
    await player.send({ data, kind: "load-state", slot: 2 });
    expect(answers()).toHaveLength(1);
  });

  it("reports a hotkey save that failed", () => {
    const player = startControls();
    player.originalQuickSave.mockReturnValue(false);
    (player.gameManager.quickSave as (slot: string) => boolean)("2");
    expect(player.posted.at(-1)).toMatchObject({ kind: "state-failed", slot: 2 });
  });

  it("tells the page that the load hotkey could not read its slot, and only once", async () => {
    const player = startControls();
    (player.gameManager.quickLoad as (slot: string) => void)("2");
    await player.send({ kind: "load-failed", slot: 2 });
    await player.send({ data: null, kind: "load-state", slot: 2 });
    const answers = player.posted.filter((message) => String(message.kind).startsWith("slot-"));
    expect(answers).toEqual([expect.objectContaining({ kind: "slot-load-failed", slot: 2 })]);
  });

  it("tells the page that the Load button could not read its slot", async () => {
    const player = startControls();
    await player.send({ kind: "load-failed", slot: 3 });
    expect(player.posted.at(-1)).toMatchObject({ kind: "slot-load-failed", slot: 3 });
  });

  it("shows none of EmulatorJS's own messages, and passes on the slot that its hotkey chose", () => {
    const player = startControls();
    const before = player.posted.length;
    player.emulator.frontend.displayMessage("LOADED STATE FROM SLOT", undefined, " 1", "success");
    expect(player.posted).toHaveLength(before);
    player.emulator.frontend.displayMessage("SET SAVE STATE SLOT TO", undefined, " 3");
    expect(player.posted.at(-1)).toMatchObject({ kind: "slot-chosen", slot: 3 });
    expect(player.showNativeMessage).not.toHaveBeenCalled();
  });

  it("removes the title that EmulatorJS writes as undefined on its drop panel", () => {
    expect(startControls().dropTitle.remove).toHaveBeenCalledTimes(1);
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
    // The core frees its state buffer itself.
    expect(_free).not.toHaveBeenCalled();
    expect(getState).not.toHaveBeenCalled();
  });

  describe("a compressed state that the page takes by itself", () => {
    const start = () => {
      const player = startControls({ packsStopState: true });
      // Nine megabytes, so it is read in several parts.
      const size = 9 * 1024 * 1024;
      const slice = vi.fn((from: number, to: number) => new Uint8Array(to - from));
      Object.assign(player.gameManager, {
        Module: { HEAPU8: { slice }, UTF8ToString: () => `${size}|8|1`, _save_state_info: () => 1 },
      });
      return { ...player, slice };
    };

    it("ends once it is no longer wanted, before it reads on", async () => {
      const player = start();
      let isWanted = true;
      const data = player.packStopState(() => isWanted)?.data;
      isWanted = false;
      await expect(data).rejects.toThrow("no longer wanted");
      expect(player.slice).toHaveBeenCalledTimes(1);
    });

    it("gives way to Stop, whose state takes the place of the one it reads", async () => {
      const player = start();
      const own = player.packStopState(() => true)?.data;
      const stop = player.packStopState()?.data;
      // One more of its own would take the memory from Stop.
      expect(player.packStopState(() => true)).toBeNull();
      await expect(own).rejects.toThrow("no longer wanted");
      expect((await stop)?.byteLength).toBeGreaterThan(0);
      expect(player.packStopState(() => true)).not.toBeNull();
    });
  });

  it("takes the place from a core that saves states in its own way, once that core runs", async () => {
    const player = startControls();
    let isRunning = false;
    const take = vi.fn(() => Promise.resolve(new Uint8Array([7])));
    Object.assign(player.gameManager, { supportsStates: () => false });
    player.window.__romWeaverOwnStates = { isRunning: () => isRunning, take };
    expect(player.stopState()).toBeNull();
    expect(player.packStopState()).toBeNull();
    isRunning = true;
    expect(await player.packStopState()?.data).toEqual(new Uint8Array([7]));
    expect(take).toHaveBeenCalledOnce();
  });

  it("asks such a core for one state at a time, and lets Stop wait for its own", async () => {
    const player = startControls();
    const answers: ((state: Uint8Array) => void)[] = [];
    const take = vi.fn(() => new Promise<Uint8Array>((resolve) => answers.push(resolve)));
    player.window.__romWeaverOwnStates = { isRunning: () => true, take };
    const own = player.packStopState(() => true)?.data;
    const stop = player.packStopState()?.data;
    expect(player.packStopState(() => true)).toBeNull();
    await Promise.resolve();
    expect(take).toHaveBeenCalledOnce();
    answers[0]?.(new Uint8Array([1]));
    expect(await own).toEqual(new Uint8Array([1]));
    await vi.waitFor(() => expect(take).toHaveBeenCalledTimes(2));
    answers[1]?.(new Uint8Array([2]));
    expect(await stop).toEqual(new Uint8Array([2]));
  });

  it("takes no place from such a core before the game is at its own", () => {
    const player = startControls({ canStop: false });
    const take = vi.fn();
    player.window.__romWeaverOwnStates = { isRunning: () => true, take };
    expect(player.packStopState()).toBeNull();
    expect(take).not.toHaveBeenCalled();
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
  it("posts option changes after start, ignoring defaults and repeated values", async () => {
    const player = startControls();
    player.emulator.frontend.changeSettingOption("fps", "show", true);
    player.emulator.frontend.changeSettingOption("fps", "hide");
    player.emulator.frontend.changeSettingOption("fps", "hide");
    player.emulator.frontend.changeSettingOption("shader", "crt-geom.glslp");
    expect(player.settingsChanges()).toEqual([
      { kind: "option", name: "fps", value: "hide" },
      { kind: "option", name: "shader", value: "crt-geom.glslp" },
    ]);
  });

  it("posts audio changes after setVolume and keeps the unmuted volume", async () => {
    const player = startControls();
    await player.command("volume", 0);
    await player.command("volume", 0.4);
    await player.command("mute", true);
    expect(player.settingsChanges()).toEqual([
      { kind: "audio", muted: true, volume: 0 },
      { kind: "audio", muted: false, volume: 0.4 },
      { kind: "audio", muted: true, volume: 0.4 },
    ]);
  });

  it("posts normalized control changes, and resets from the built-in defaults", async () => {
    const player = startControls();
    await player.command("bind-clear", { id: 8, player: 0 });
    await player.command("autofire", { id: 8, player: 0, value: true });
    expect(player.settingsChanges()).toEqual([
      {
        controls: { 0: { 8: { keyCode: 0 } } },
        kind: "controls",
        previousControls: { 0: { 8: { gamepad: "BUTTON_1", keyCode: 90 } } },
      },
      {
        controls: { 0: { 8: { autofire: true, keyCode: 0 } } },
        kind: "controls",
        previousControls: { 0: { 8: { keyCode: 0 } } },
      },
    ]);
    Object.assign(player.emulator, {
      __romWeaverBuiltinControls: {
        0: { 8: { value: 65, value2: "BUTTON_2" } },
      },
    });
    await player.command("bind-reset");
    expect(player.emulator.controls[0]?.[8]).toEqual({ value: 65, value2: "BUTTON_2" });
    expect(player.settingsChanges().at(-1)).toEqual({
      controls: { 0: { 8: { gamepad: "BUTTON_2", keyCode: 65 } } },
      kind: "controls",
      reset: true,
    });
  });

  it("applies bind-reset-to without echoing and syncs live settings silently", async () => {
    const player = startControls();
    const before = player.settingsChanges().length;
    await player.command("bind-reset-to", { 0: { 8: { gamepad: "BUTTON_2", keyCode: 65 } } });
    expect(player.emulator.controls[0]?.[8]).toEqual({ value: 65, value2: "BUTTON_2" });
    await player.command("sync-settings", {
      controls: { 0: { 8: { gamepad: "BUTTON_1", keyCode: 66 } } },
      muted: false,
      options: { fps: "hide", shader: "crt-geom.glslp" },
      volume: 0.2,
    });
    expect(player.changeSettingOption).toHaveBeenCalledWith("fps", "hide", true);
    expect(player.changeSettingOption).toHaveBeenCalledWith("shader", "crt-geom.glslp", true);
    expect(player.emulator.volume).toBe(0.2);
    expect(player.emulator.muted).toBe(false);
    expect(player.emulator.controls[0]?.[8]).toEqual({ value: 66, value2: "BUTTON_1" });
    expect(player.settingsChanges()).toHaveLength(before);
  });

  it("merges sparse controls onto four-player defaults for reset, reset-to and sync", async () => {
    const player = startControls();
    (player.window as Record<string, unknown>).__romWeaverInheritedControls = {
      0: { 8: { value: 90, value2: "BUTTON_1" } },
    };
    await player.command("bind-reset");
    expect(player.emulator.setupKeys).toHaveBeenCalled();
    expect(player.emulator.controls[0]?.[8]).toEqual({ value: 90, value2: "BUTTON_1" });
    expect(player.emulator.controls[0]?.[9]).toEqual({ value: 67, value2: "BUTTON_3" });
    expect(player.emulator.controls[1]).toEqual({});
    expect(player.emulator.controls[2]).toEqual({});
    expect(player.emulator.controls[3]).toEqual({});
    expect(player.settingsChanges().at(-1)).toMatchObject({ kind: "controls", reset: true });

    await player.command("bind-reset-to", { 0: { 8: { keyCode: 81 } } });
    expect(player.emulator.controls[0]?.[8]).toEqual({ value: 81, value2: "" });
    expect(player.emulator.controls[0]?.[9]).toEqual({ value: 67, value2: "BUTTON_3" });
    expect(player.emulator.controls[1]).toEqual({});
    expect(player.emulator.controls[2]).toEqual({});
    expect(player.emulator.controls[3]).toEqual({});

    await player.command("sync-settings", { controls: { 0: { 8: { keyCode: 82 } } } });
    expect(player.emulator.controls[0]?.[8]).toEqual({ value: 82, value2: "" });
    expect(player.emulator.controls[0]?.[9]).toEqual({ value: 67, value2: "BUTTON_3" });
    expect(player.emulator.controls[1]).toEqual({});
    expect(player.emulator.controls[2]).toEqual({});
    expect(player.emulator.controls[3]).toEqual({});

    await player.command("bind-clear-all");
    expect(player.emulator.controls[0]?.[8]).toEqual({ value: 0, value2: "" });
    for (const index of [0, 1, 2, 3]) expect(player.emulator.controls[index]).toBeTypeOf("object");
  });

  it("clears a player override that the launch-time built-in snapshot does not hold", async () => {
    const player = startControls();
    Object.assign(player.emulator, {
      __romWeaverBuiltinControls: {
        0: { 8: { value: 90, value2: "BUTTON_1" } },
        1: {},
        2: {},
        3: {},
      },
      defaultControllers: {
        1: { 8: { value: 88, value2: "BUTTON_2" } },
      },
    });
    await player.command("bind-reset-to", { 0: { 8: { keyCode: 81 } } });
    expect(player.emulator.controls[1]?.[8]).toBeUndefined();
    for (const index of [0, 1, 2, 3]) expect(player.emulator.controls[index]).toBeTypeOf("object");
  });

  it("re-posts options changed back after they were synced", async () => {
    const player = startControls();
    player.emulator.frontend.changeSettingOption("shader", "crt-geom.glslp");
    await player.command("sync-settings", { options: { shader: "sabr" } });
    player.emulator.frontend.changeSettingOption("shader", "crt-geom.glslp");
    expect(player.settingsChanges()).toEqual([
      { kind: "option", name: "shader", value: "crt-geom.glslp" },
      { kind: "option", name: "shader", value: "crt-geom.glslp" },
    ]);
  });

  it("re-posts audio changed back after it was synced", async () => {
    const player = startControls();
    await player.command("volume", 0.4);
    await player.command("sync-settings", { muted: false, volume: 0.8 });
    await player.command("volume", 0.4);
    expect(player.settingsChanges()).toEqual([
      { kind: "audio", muted: false, volume: 0.4 },
      { kind: "audio", muted: false, volume: 0.4 },
    ]);
  });

  it("posts user cheats after add, toggle and remove, excluding permanent cheats", async () => {
    const player = startControls();
    player.emulator.cheats = [{ checked: false, code: "AAAA", desc: "Built in", is_permanent: true }];
    await player.command("cheat-add", { code: "BBBB", name: "Lives" });
    await player.command("cheat-toggle", { index: 1, value: false });
    await player.command("cheat-remove", 1);
    expect(player.settingsChanges()).toEqual([
      { cheats: [{ checked: true, code: "BBBB", desc: "Lives" }], kind: "cheats" },
      { cheats: [{ checked: false, code: "BBBB", desc: "Lives" }], kind: "cheats" },
      { cheats: [], kind: "cheats" },
    ]);
    expect(player.emulator.cheats).toEqual([{ checked: false, code: "AAAA", desc: "Built in", is_permanent: true }]);
  });
});
