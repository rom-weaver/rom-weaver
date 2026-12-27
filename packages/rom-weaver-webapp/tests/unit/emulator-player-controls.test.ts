import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";
import { createPlayerControlsScript } from "../../src/public/react/components/emulator-player-controls.ts";

type Message = Record<string, unknown>;

/** Runs the frame script against a fake EmulatorJS with a running two-disc game. */
const startControls = () => {
  const posted: Message[] = [];
  let receive: ((event: { data: Message; source: unknown }) => unknown) | undefined;
  const memory = new Set<string>();
  let disc = 0;
  const gameManager = {
    FS: { analyzePath: (path: string) => ({ exists: memory.has(path) }) },
    getCurrentDisk: () => disc,
    getDiskCount: () => 2,
    getState: () => new Uint8Array([1, 2]),
    quickLoad: vi.fn(),
    quickSave: vi.fn((slot: string) => {
      memory.add(`/${slot}-quick.state`);
      return true;
    }),
    setCurrentDisk: vi.fn((next: number) => {
      disc = next;
    }),
    supportsStates: () => true,
  };
  const emulator = {
    capture: { photo: { format: "png", source: "canvas", upscale: 1 } },
    frontend: {
      elements: {
        menu: { classList: { add: vi.fn(), contains: () => false, remove: vi.fn() } },
        parent: { focus: vi.fn() },
      },
      menu: { close: vi.fn(), open: vi.fn() },
      settingsMenuOpen: false,
    },
    gameManager,
    getSettingValue: () => null,
    pause: vi.fn(),
    takeScreenshot: () => Promise.resolve({ format: "png", screenshot: new Uint8Array([9]) }),
    volume: 0.5,
  };
  const parent = { postMessage: (message: Message) => posted.push(message) };
  const window: Record<string, unknown> = {
    addEventListener: (kind: string, listener: typeof receive) => {
      if (kind === "message") receive = listener;
    },
    parent,
  };
  runInNewContext(createPlayerControlsScript('"game"', '"Game"'), {
    clearTimeout,
    console,
    document: { documentElement: { classList: { add: vi.fn(), toggle: vi.fn() } } },
    setInterval: () => 0,
    setTimeout,
    window,
  });
  const originalQuickLoad = gameManager.quickLoad;
  (window.__romWeaverStartControls as (player: unknown) => void)(emulator);
  const send = async (data: Message, source: unknown = parent) => {
    await receive?.({ data: { gameId: "game", source: "rom-weaver-emulator", ...data }, source });
  };
  const command = (name: string, value?: unknown) =>
    send({ command: name, focus: true, kind: "player-command", value });
  return { command, emulator, gameManager, originalQuickLoad, posted, send };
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
    expect(player.posted.at(-1)).toMatchObject({ gameLabel: "Game", slot: 3, thumbnail: new Uint8Array([9]) });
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

  it("is left out of the headless boot check, which also keeps EmulatorJS's buttons as they are", () => {
    const player = createEmulatorDocument("/data/", "blob:game", "game.nes", "nes");
    const headless = createEmulatorDocument("/data/", "blob:game", "game.nes", "nes", { headless: true });
    expect(player).toContain("saveState: false");
    expect(player).toContain("__romWeaverStartControls");
    expect(headless).not.toContain("saveState: false");
    expect(headless).not.toContain("__romWeaverStartControls");
    expect(headless).not.toContain("rw-native-controls");
  });

  it("turns the on-screen gamepad on for a touch screen, whatever its user agent says", () => {
    const player = createEmulatorDocument("/data/", "blob:game", "game.nes", "nes");
    const line = player.split("\n").find((candidate) => candidate.includes('"virtual-gamepad": "enabled"')) ?? "";
    for (const [coarse, expected] of [
      [true, { "ff-ratio": "3.0", "virtual-gamepad": "enabled" }],
      [false, { "ff-ratio": "3.0" }],
    ] as const) {
      const context = { EJS_defaultOptions: { "ff-ratio": "3.0" }, matchMedia: () => ({ matches: coarse }) };
      runInNewContext(line, context);
      expect(context.EJS_defaultOptions).toEqual(expected);
    }
  });
});
