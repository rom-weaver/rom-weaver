// @vitest-environment happy-dom
import { readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchFile } from "../../src/emulator-player/download.ts";
import { pickGameFile } from "../../src/emulator-player/game-file.ts";
import { GameManager } from "../../src/emulator-player/game-manager.ts";
import { Player } from "../../src/emulator-player/player.ts";
import { SHADERS } from "../../src/emulator-player/shaders.ts";
import type { CoreModule, PlayerConfig } from "../../src/emulator-player/types.ts";
import {
  PLAYER_MENU_SCRIPT,
  type PlayerMenuData,
  TAG_PLAYER_SETTINGS,
} from "../../src/public/react/components/emulator-player-menu-script.ts";
import { EMULATOR_KEY_MAP, SHIPPED_CORES } from "../../src/storage/browser/emulator-settings-schema.ts";

/** A core with an in-memory file system. `calls` holds what the player asked of it, by the export's name. */
const createCore = (answers: Record<string, unknown> = {}) => {
  const calls: [string, ...unknown[]][] = [];
  const files = new Map<string, string | Uint8Array>();
  const folders = new Set(["/"]);
  const FS = {
    analyzePath: (path: string) => ({ exists: files.has(path) || folders.has(path) }),
    filesystems: { IDBFS: {} },
    mkdir: (path: string) => folders.add(path),
    mount: vi.fn(),
    readFile: (path: string) => files.get(path),
    syncfs: (_populate: boolean, done: () => void) => {
      done();
    },
    unlink: (path: string) => files.delete(path),
    unmount: vi.fn(),
    writeFile: (path: string, data: string | Uint8Array) => files.set(path, data),
  };
  const module = {
    FS,
    _get_core_options_json: 1,
    abort: vi.fn(),
    callMain: vi.fn(),
    callbacks: {},
    cwrap:
      (name: string) =>
      (...args: unknown[]) => {
        calls.push([name, ...args]);
        return answers[name];
      },
    resumeMainLoop: vi.fn(),
  } as unknown as CoreModule;
  const inputs = () => calls.filter(([name]) => name === "simulate_input").map(([, ...args]) => args);
  return { calls, files, inputs, module };
};

const createPlayer = (config: Partial<PlayerConfig> = {}) => {
  document.body.innerHTML = '<div id="game"></div>';
  return new Player("#game", {
    backgroundColor: "#000",
    dataPath: "/data/",
    defaultOptions: {},
    gameName: "game",
    gameUrl: "blob:game",
    hideSettings: [],
    language: "en",
    logsCore: false,
    noAutoFocus: true,
    startOnLoad: false,
    system: "nes",
    threads: true,
    ...config,
  });
};

/** A player whose game runs. As on the page, the script that names the settings' rows hooks it first. */
const runGame = (config: Partial<PlayerConfig> = {}, answers: Record<string, unknown> = {}) => {
  const core = createCore(answers);
  const player = createPlayer(config);
  const page: { EJS_emulator?: Player } = {};
  runInNewContext(TAG_PLAYER_SETTINGS, { window: page });
  page.EJS_emulator = player;
  player.Module = core.module;
  player.gameManager = new GameManager(core.module, player);
  player.fileName = "game.nes";
  player.startGame();
  return { core, player };
};

const press = (player: Player, name: string, type: "keydown" | "keyup" = "keydown") => {
  const code = Number(Object.entries(EMULATOR_KEY_MAP).find(([, key]) => key === name)?.[0]);
  const event = new KeyboardEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "keyCode", { value: code });
  player.frontend.elements.parent.dispatchEvent(event);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("MediaRecorder", { isTypeSupported: () => true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("pickGameFile", () => {
  const extensions = ["bin", "ccd", "chd", "cue", "iso", "m3u"];

  it.each([
    ["a playlist of a PlayStation game", ["a.cue", "a.bin", "game.m3u"], "pcsx_rearmed", "game.m3u"],
    ["a cue sheet on another core", ["game.m3u", "a.bin", "a.cue"], "genesis_plus_gx", "a.cue"],
    ["a cue sheet before its track", ["a.bin", "a.cue"], "pcsx_rearmed", "a.cue"],
    ["a disc image before other files", ["readme.bin", "Game.ISO"], "yabause", "Game.ISO"],
    ["the first file that the core reads", ["readme.txt", "game.bin"], "picodrive", "game.bin"],
    ["the first file when the core names none of them", ["game.xyz", "b.xyz"], "fceumm", "game.xyz"],
  ])("opens %s", (_name, names, core, expected) => {
    expect(pickGameFile(names, core, extensions)).toBe(expected);
  });
});

describe("the player's cores and shaders", () => {
  it("runs only cores that the app ships", () => {
    expect(
      Object.values(createPlayer().getCores())
        .flat()
        .filter((core) => !SHIPPED_CORES.includes(core)),
    ).toEqual([]);
  });

  it("starts the system's first core, unless another one of its cores is chosen", () => {
    expect(createPlayer({ system: "segaMS" }).getCore()).toBe("smsplus");
    expect(createPlayer({ defaultOptions: { retroarch_core: "picodrive" }, system: "segaMS" }).getCore()).toBe(
      "picodrive",
    );
    expect(createPlayer({ defaultOptions: { retroarch_core: "mgba" }, system: "segaMS" }).getCore()).toBe("smsplus");
  });

  it("has the source of every shader that it offers", () => {
    const sources = readdirSync("src/emulator-player/shaders");
    expect(
      Object.values(SHADERS)
        .map(({ file }) => file)
        .sort(),
    ).toEqual(sources.sort());
  });

  it("downloads a shader once it is picked, and turns it on", async () => {
    const { core, player } = runGame();
    const fetched = vi.fn(async () => new Response("source"));
    vi.stubGlobal("fetch", fetched);
    player.frontend.changeSettingOption("shader", "crt-geom.glslp");
    await vi.waitFor(() => {
      expect(core.calls.at(-1)).toEqual(["shader_enable", 1]);
    });
    expect(fetched).toHaveBeenCalledExactlyOnceWith("/data/shaders/crt-geom.glsl.txt");
    expect(core.files.get("/shader/shader.glslp")).toContain('shader0 = "crt-geom.glsl"');
    expect(core.files.has("/shader/crt-geom.glsl")).toBe(true);
  });
});

describe("keys and gamepads", () => {
  it("presses and releases the input that a key is bound to", () => {
    const { core, player } = runGame();
    press(player, "x");
    press(player, "x", "keyup");
    expect(core.inputs()).toEqual([
      [0, 0, 1],
      [0, 0, 0],
    ]);
  });

  it("tilts a stick all the way for a key", () => {
    const { core, player } = runGame({ system: "psx" });
    press(player, "h");
    expect(core.inputs()).toEqual([[0, 16, 0x7fff]]);
  });

  it("leaves out inputs that the system does not have", () => {
    const { core, player } = runGame();
    press(player, "h");
    expect(core.inputs()).toEqual([]);
    expect(player.defaultControllers[0]?.[16]).toBeUndefined();
  });

  it("repeats an autofire input until its key goes up", () => {
    const { core, player } = runGame({ defaultControls: { 0: { 0: { autofire: true } } } });
    press(player, "x");
    vi.advanceTimersByTime(200);
    press(player, "x", "keyup");
    vi.advanceTimersByTime(500);
    expect(core.inputs()).toEqual([
      [0, 0, 0],
      [0, 0, 1],
      [0, 0, 0],
    ]);
  });

  it("binds the next key to a control that waits for one", () => {
    const { core, player } = runGame();
    const { controlMenu } = player.frontend;
    controlMenu.querySelector('[data-index="1"][data-id="8"]')?.dispatchEvent(new MouseEvent("mousedown"));
    expect(player.frontend.isRemapping()).toBe(true);
    press(player, "m");
    expect(player.frontend.isRemapping()).toBe(false);
    press(player, "m");
    expect(core.inputs()).toEqual([[1, 8, 1]]);
  });

  it("follows a gamepad's buttons and the direction of its stick", () => {
    const pad = { axes: [0, 0], buttons: [{ pressed: false }], id: "Pad", index: 2 };
    vi.stubGlobal("navigator", { getGamepads: () => [null, null, pad] });
    const { core, player } = runGame({ system: "psx" });
    vi.advanceTimersByTime(10);
    expect(player.frontend.gamepadSelection[0]).toBe("Pad_2");
    Object.assign(pad, { axes: [-0.5, 0], buttons: [{ pressed: true }] });
    vi.advanceTimersByTime(10);
    // Both of the stick's inputs are bound to this axis, and each of them moves it.
    const tilt = [
      [0, 16, 0],
      [0, 17, 0x7fff * 0.5],
    ];
    expect(core.inputs()).toEqual([...tilt, ...tilt, [0, 8, 1]]);
  });

  it.each([
    ["a mouse", "mouse", 1],
    ["a finger", "touch", 0],
  ])("locks the pointer for %s as the core wants", (_name, pointerType, locks) => {
    const { player } = runGame();
    const request = vi.fn();
    Object.assign(player.frontend.canvas, { requestPointerLock: request });
    player.enableMouseLock = true;
    player.frontend.canvas.dispatchEvent(new PointerEvent("click", { pointerType }));
    expect(request).toHaveBeenCalledTimes(locks);
  });

  it("takes a click where the browser has no pointer lock", () => {
    const { player } = runGame();
    Object.assign(player.frontend.canvas, { requestPointerLock: undefined });
    player.enableMouseLock = true;
    const failed = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onError = vi.fn();
    window.addEventListener("error", onError);
    player.frontend.canvas.dispatchEvent(new PointerEvent("click", { pointerType: "mouse" }));
    window.removeEventListener("error", onError);
    expect(onError).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });

  it("keeps speed and slot keys from the core", () => {
    const { core, player } = runGame();
    player.gameManager?.simulateInput(0, 27, 1);
    player.gameManager?.simulateInput(0, 26, 1);
    expect(core.inputs()).toEqual([]);
    expect(core.calls.slice(-2)).toEqual([
      ["toggle_fastforward", 1],
      ["ejs_set_variable", "save-state-slot", "2"],
    ]);
  });
});

describe("the settings that the page reads", () => {
  const readMenu = (player: Player): PlayerMenuData =>
    runInNewContext(`${PLAYER_MENU_SCRIPT}; createPlayerMenu(() => emulator).read()`, {
      console,
      document,
      emulator: player,
      TextEncoder,
    }) as PlayerMenuData;

  const coreOptions = JSON.stringify({
    options: [
      {
        current: "pal",
        default: "ntsc",
        desc: "Region",
        info: "The console's region",
        key: "core_region",
        values: [
          { label: "NTSC", value: "ntsc" },
          { label: "PAL", value: "pal" },
        ],
      },
      { default: "on", desc: "Fixed", key: "core_fixed", values: [{ label: "On", value: "on" }] },
    ],
  });

  it("lists them by section, with the core's own", () => {
    const { player } = runGame({ hideSettings: ["rewindEnabled"] }, { get_core_options_json: coreOptions });
    const { controls, sections } = readMenu(player);
    expect(sections.map(({ title }) => title)).toEqual([
      "Graphics Settings",
      "Screen Capture",
      "Speed Options",
      "Input Options",
      "Save States",
      "Core Options",
    ]);
    expect(sections.at(-1)?.settings).toMatchObject([
      { defaultValue: "ntsc", info: "The console's region", label: "Region", value: "pal" },
    ]);
    expect(sections[2]?.settings.map(({ label }) => label)).not.toContain("Rewind Enabled (Requires restart)");
    expect(controls.slice(0, 2)).toMatchObject([
      { id: 8, label: "A" },
      { id: 0, label: "B" },
    ]);
  });

  it("gives the core the page's stored value over its own", () => {
    const { core, player } = runGame(
      { defaultOptions: { core_region: "ntsc" } },
      { get_core_options_json: coreOptions },
    );
    expect(core.calls.filter(([name, option]) => name === "ejs_set_variable" && option === "core_region")).toEqual([
      ["ejs_set_variable", "core_region", "pal"],
      ["ejs_set_variable", "core_region", "ntsc"],
    ]);
    expect(player.frontend.settings).toEqual({});
  });

  it("translates the player's words and leaves others as they are", () => {
    const { player } = runGame({ translations: { A: "Taste A", Shaders: "Filter" } });
    const { controls, sections } = readMenu(player);
    expect(controls[0]?.label).toBe("Taste A");
    expect(sections[0]?.settings[0]?.label).toBe("Filter");
    expect(sections[0]?.settings[1]?.label).toBe("FPS");
  });
});

describe("recordings", () => {
  it("frees a video's URL once its download has had time to start", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: () => undefined } as never);
    Object.assign(HTMLCanvasElement.prototype, { captureStream: () => ({ addTrack: () => undefined }) });
    class Recorder extends EventTarget {
      static isTypeSupported = () => true;
      start() {
        // Nothing to record here.
      }
      stop() {
        this.dispatchEvent(new Event("stop"));
      }
    }
    vi.stubGlobal("MediaRecorder", Recorder);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const created = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:video");
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    const { player } = runGame();
    player.screenRecord().stop();
    expect(created).toHaveBeenCalledOnce();
    expect(revoked).not.toHaveBeenCalled();
    vi.advanceTimersByTime(30_000);
    expect(revoked).toHaveBeenCalledExactlyOnceWith("blob:video");
  });
});

describe("downloads", () => {
  it("asks no other site for a core that is missing", async () => {
    vi.useRealTimers();
    vi.stubGlobal("SharedArrayBuffer", ArrayBuffer);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetched = vi.fn(async (_url: string) => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetched);
    const player = createPlayer({ startOnLoad: true });
    player.begin();
    await vi.waitFor(() => {
      expect(player.failedToStart).toBe(true);
    });
    expect(fetched.mock.calls.map(([url]) => url.replace(/\?.*/, ""))).toEqual([
      "/data/cores/reports/fceumm.json",
      "/data/cores/fceumm-thread-wasm.data",
    ]);
  });

  it("hands on the exact buffer that the page gives for the game", async () => {
    const buffer = new ArrayBuffer(8);
    vi.stubGlobal("fetch", async () => ({ arrayBuffer: async () => buffer }));
    const { bytes, filename } = await fetchFile("blob:http://app.test/id#/game.nes");
    expect(bytes.buffer).toBe(buffer);
    expect(filename).toBe("game.nes");
  });

  it("tells how much of a file has arrived", async () => {
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array(4), { headers: { "Content-Length": "8" } }));
    const progress = vi.fn();
    await fetchFile("http://app.test/core.data", progress);
    expect(progress.mock.calls).toEqual([
      ["", "downloading"],
      [" 50%", "downloading"],
    ]);
  });
});
