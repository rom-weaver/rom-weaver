/** What a core prints and what of it reaches the app log. Runs the frame's real script. */
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureLogger } from "../../src/lib/logging.ts";
import { createCoreLogScript, installCoreLogHost } from "../../src/public/react/components/emulator-core-log.ts";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";
import { PS2_CORE } from "../../src/public/react/components/emulatorjs.ts";
import type { LogLevel, LogRecord } from "../../src/types/logging.ts";

type Print = (text: string) => void;
type RuntimeOptions = { print: Print; printErr: Print };
type Frame = {
  EJS_Runtime?: (options: RuntimeOptions) => Promise<{ callMain: (args: string[]) => void }>;
  __romWeaverReportCoreProblems?: () => void;
};

const ORIGIN = "https://roms.example.test";
const records: LogRecord[] = [];
const lines = () => records.map(({ level, message, namespace }) => `${level} ${namespace}: ${message}`);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance", "setTimeout"] });
  installCoreLogHost();
  configureLogger({ sink: (record) => records.push(record) });
});

afterEach(() => {
  vi.useRealTimers();
  configureLogger({ level: "warn", sink: null });
  records.length = 0;
});

/** Opens a player's frame at `level` and runs its core as EmulatorJS does. */
const openCore = async (level: LogLevel, { core = "nes", headless = false } = {}) => {
  configureLogger({ level });
  const host = (globalThis as { __romWeaverCoreLog?: unknown }).__romWeaverCoreLog;
  const window: Frame & Record<string, unknown> = {
    parent: { __romWeaverCoreLog: host, location: { origin: ORIGIN } },
  };
  const frameConsole = { log: vi.fn(), warn: vi.fn() };
  const events = new Map<string, () => void>();
  const context = createContext({
    console: frameConsole,
    document: { addEventListener: (type: string, listener: () => void) => events.set(type, listener) },
    performance,
    setTimeout,
    window,
  });
  runInContext(createCoreLogScript({ core, headless }), context);
  const files = { config: "audio_latency = 64\n" };
  const FS = {
    readFile: () => files.config,
    writeFile: (_path: string, text: string) => {
      files.config = text;
    },
  };
  const native = { callMain: vi.fn(), print: vi.fn(), printErr: vi.fn() };
  let print: Print = (text) => frameConsole.log(text);
  // TabStationToo prints to the console, and its options go no further.
  if (core !== PS2_CORE) {
    const options: RuntimeOptions = { print: native.print, printErr: native.printErr };
    window.EJS_Runtime = (given) => {
      print = given.printErr;
      return Promise.resolve({ callMain: native.callMain, FS });
    };
    const module = await window.EJS_Runtime(options);
    module.callMain(["/game.nes"]);
  }
  return { events, files, frameConsole, native, print: (text: string) => print(text), window };
};

/** What a core finds in its options file, once RetroArch has asked EmulatorJS for it. */
const readCoreOptions = async (level: LogLevel, core: string) => {
  configureLogger({ level });
  const host = (globalThis as { __romWeaverCoreLog?: unknown }).__romWeaverCoreLog;
  const window: Record<string, unknown> = { parent: { __romWeaverCoreLog: host, location: { origin: ORIGIN } } };
  const context = createContext({ console, document: { addEventListener: vi.fn() }, performance, setTimeout, window });
  runInContext(createCoreLogScript({ core }), context);
  const files = new Map<string, string>();
  const FS = {
    readFile: (path: string) => files.get(path) ?? "",
    writeFile: (path: string, text: string) => files.set(path, text),
  };
  const callbacks = { setupCoreSettingFile: (path: string) => void FS.writeFile(path, 'saved = "1"\n') };
  window.EJS_Runtime = () => Promise.resolve({ callbacks, callMain: vi.fn(), FS });
  const start = window.EJS_Runtime as (options: object) => Promise<{ callMain: (args: string[]) => void }>;
  (await start({})).callMain([]);
  callbacks.setupCoreSettingFile("/core.opt");
  return files.get("/core.opt");
};

describe("a core that rom-weaver builds", () => {
  it.each([
    ["dolphin", "info", 'dolphin_log_level = "3"'],
    ["dolphin", "debug", 'dolphin_log_level = "4"'],
    ["dolphin", "trace", 'dolphin_log_level = "5"'],
    ["3ds", "info", 'citra_log_level = "Info"'],
    ["3ds", "debug", 'citra_log_level = "Info"'],
    ["3ds", "trace", 'citra_log_level = "Trace"'],
  ] as const)("prints as much as the log needs: %s at %s", async (core, level, option) => {
    expect(await readCoreOptions(level, core)).toBe(`${option}\nsaved = "1"\n`);
  });

  it("leaves the options of other cores and of a log that is off as they are", async () => {
    expect(await readCoreOptions("trace", "nes")).toBe('saved = "1"\n');
    expect(await readCoreOptions("off", "dolphin")).toBe('saved = "1"\n');
  });

  it.each([
    ["info", "info"],
    ["debug", "dev"],
    ["trace", "debug"],
  ] as const)("gets its level through the page on PlayStation 2: %s", async (level, own) => {
    const { window } = await openCore(level, { core: PS2_CORE });
    expect(window.__romWeaverPs2LogLevel).toBe(own);
    expect(createEmulatorDocument("/data/", "blob:game", "game.iso", PS2_CORE)).toContain(
      "logLevel: window.__romWeaverPs2LogLevel",
    );
  });
});

describe("a core's log", () => {
  it.each([
    ["debug", 1, 1],
    ["trace", 0, 0],
    ["info", 1, 2],
  ] as const)("is asked of RetroArch at the %s level", async (level, frontend, libretro) => {
    const { files, native } = await openCore(level);
    expect(native.callMain).toHaveBeenCalledExactlyOnceWith(["-v", "/game.nes"]);
    expect(files.config).toBe(
      `audio_latency = 64\nfrontend_log_level = ${frontend}\nlibretro_log_level = ${libretro}\n`,
    );
  });

  it("keeps the 3DS core's info lines, which say why a game did not start", async () => {
    const { files } = await openCore("info", { core: "3ds" });
    expect(files.config).toContain("libretro_log_level = 1\n");
  });

  it("reads the level that the core itself names, when another line's tag comes first", async () => {
    const { print } = await openCore("trace", { core: "dolphin" });
    print("[libretro WARN] 00:01:002 DVDThread.cpp:262 D[DVD]: Starting a read");
    print("[libretro WARN] 00:01:002 OGLGfx.cpp:95 E[Host GPU]: GL_INVALID_OPERATION");
    print("[libretro WARN] 00:01:002 FileMonitor.cpp:85 W[FileMon]:      12 kB opening.bnr");
    print("[libretro WARN] [   0.5] Service.FS <Trace> file.cpp:Read:61: Read romfs");
    print("[libretro WARN] 00:01:003 EXI_DeviceIPL.cpp:306 N[OSREPORT]: Start game");
    expect(records.map(({ level }) => level)).toEqual(["trace", "error", "trace", "trace", "debug"]);
  });

  it("is left alone when logging is off", async () => {
    const { native, print, window } = await openCore("off");
    print("[ERROR] [Content] Failed to load content.");
    window.__romWeaverReportCoreProblems?.();
    expect(native.callMain).toHaveBeenCalledExactlyOnceWith(["/game.nes"]);
    expect(native.printErr).toHaveBeenCalledOnce();
    expect(records).toEqual([]);
  });

  it("is left alone in a boot check, unless the log level asks for it", async () => {
    const quiet = await openCore("info", { headless: true });
    expect(quiet.native.callMain).toHaveBeenCalledExactlyOnceWith(["/game.nes"]);
    const live = await openCore("debug", { headless: true });
    live.print("[INFO] [SRAM] Skipping SRAM load.");
    expect(lines()).toEqual(["debug emulator:nes: [INFO] [SRAM] Skipping SRAM load."]);
  });

  it("does not repeat a flag that the player gave", async () => {
    const { native, window } = await openCore("debug");
    const module = await window.EJS_Runtime?.({ print: vi.fn(), printErr: vi.fn() });
    module?.callMain(["-v", "/game.3ds"]);
    expect(native.callMain).toHaveBeenLastCalledWith(["-v", "/game.3ds"]);
  });

  it("reaches the app log at its own level, without the core's times, colors or the site's address", async () => {
    const { native, print } = await openCore("trace", { core: "dolphin" });
    print("[libretro INFO] 14:29:758 Boot.cpp:376 N[BOOT]: SCM Git revision: aaef426b\n");
    print("[libretro WARN] [   0.038919] Loader <Warning> The file has a different type");
    print("[libretro ERROR] 14:43:673 Boot.cpp:869 E[BOOT]: Could not boot /game.iso");
    print("[DEBUG] [Environ]: GET_VARIABLE: dolphin_efb_scale = 1");
    print("[INFO] [Environ] SET_MESSAGE: Failed to load ROM metadata.");
    print(`\u001b[32mopened ${ORIGIN}/game`);
    print("Aborted(out of memory)");
    expect(lines()).toEqual([
      "debug emulator:dolphin: [libretro INFO] Boot.cpp:376 N[BOOT]: SCM Git revision: aaef426b",
      "warn emulator:dolphin: [libretro WARN] Loader <Warning> The file has a different type",
      "error emulator:dolphin: [libretro ERROR] Boot.cpp:869 E[BOOT]: Could not boot /game.iso",
      "trace emulator:dolphin: [DEBUG] [Environ]: GET_VARIABLE: dolphin_efb_scale = 1",
      "warn emulator:dolphin: [INFO] [Environ] SET_MESSAGE: Failed to load ROM metadata.",
      "debug emulator:dolphin: opened /game",
      "error emulator:dolphin: Aborted(out of memory)",
    ]);
    // EmulatorJS still gets every line.
    expect(native.printErr).toHaveBeenCalledTimes(7);
  });

  it("keeps its level when threads print at once", async () => {
    const { print } = await openCore("trace", { core: "3ds" });
    print('[libretro DEBUG] [INFO] [Display] Found display driver: "gl".');
    print("[   0.038919] Loader <Error> loader.cpp:GetLoader:174: no loader");
    print("14:43:672 Boot.cpp:364 W[COMMON]: Suppressed popup");
    expect(lines()).toEqual([
      'debug emulator:3ds: [INFO] [Display] Found display driver: "gl".',
      "error emulator:3ds: Loader <Error> loader.cpp:GetLoader:174: no loader",
      "warn emulator:3ds: Boot.cpp:364 W[COMMON]: Suppressed popup",
    ]);
  });

  it("leaves out trace lines and the errors of every healthy game at the debug level", async () => {
    const { print } = await openCore("debug");
    print("[DEBUG] [Environ] GET_VARIABLE: fceumm_region = Auto");
    print("[ERROR] [GL] none shader not supported, falling back to stock GLSL.");
    print("[ERROR] [EMSCRIPTEN]: Could not get screen dimensions!");
    print("[ERROR] [GLSL] Failed to compile vertex shader #0");
    expect(lines()).toEqual(["error emulator:nes: [ERROR] [GLSL] Failed to compile vertex shader #0"]);
  });

  it("is read from the PlayStation 2 core's console, which marks levels by color", async () => {
    const { frameConsole } = await openCore("trace", { core: PS2_CORE });
    const core = (frameConsole as unknown as { log: Print }).log;
    core("[tabstationtoo] \u001b[32m\u001b[1m[    0.3810]   CRC: 004547F1\u001b[0m");
    core("[tabstationtoo] \u001b[31m\u001b[1m[    4.0506] Failed to read sector LSN #40\u001b[0m");
    core("[tabstationtoo] \u001b[35m\u001b[1m[    0.3484] Failed to parse CHD TOC\u001b[0m");
    core("[tabstationtoo] \u001b[37m\u001b[1m[    0.3445] Mechacon version: 0x00020603\u001b[0m");
    core("[tabstationtoo] Renderer: hardware");
    core("[tabstationtoo-perf] speed 100%");
    core("another script's line");
    expect(lines()).toEqual([
      `debug emulator:${PS2_CORE}: CRC: 004547F1`,
      `error emulator:${PS2_CORE}: Failed to read sector LSN #40`,
      `warn emulator:${PS2_CORE}: Failed to parse CHD TOC`,
      `trace emulator:${PS2_CORE}: Mechacon version: 0x00020603`,
      `debug emulator:${PS2_CORE}: Renderer: hardware`,
    ]);
  });
});

describe("below the debug level, a core's log", () => {
  it("stays out of the app log while the game runs", async () => {
    const { print } = await openCore("info");
    print("[libretro ERROR] IllegalOpcode at PC=$0200");
    vi.runAllTimers();
    expect(records).toEqual([]);
  });

  it("gives its warnings and errors once the player says that the game failed", async () => {
    const { print, window } = await openCore("info");
    print("[INFO] [Core] Geometry: 320x240");
    print("[libretro WARN] bad header");
    print("[libretro WARN] bad header");
    print("[libretro ERROR] memory fault");
    window.__romWeaverReportCoreProblems?.();
    window.__romWeaverReportCoreProblems?.();
    expect(lines()).toEqual([
      "warn emulator:nes: The core's warnings and errors before the game failed:\n" +
        "[libretro WARN] bad header\n[libretro ERROR] memory fault",
    ]);
  });

  it("gives only its errors, as an error, at the error level", async () => {
    const { print, window } = await openCore("error");
    print("[libretro WARN] bad header");
    print("[libretro ERROR] memory fault");
    window.__romWeaverReportCoreProblems?.();
    expect(lines()).toEqual([
      "error emulator:nes: The core's errors before the game failed:\n[libretro ERROR] memory fault",
    ]);
  });

  it.each([
    ["nes", "[ERROR] [Content] Failed to load content."],
    ["dolphin", "[ERROR] [Content]: Failed to load content"],
    ["n64", "Aborted(unreachable)"],
  ])("gives them when the %s core refuses the game or stops (%s)", async (core, line) => {
    const { print } = await openCore("info", { core });
    print("[libretro ERROR] unsupported/invalid CD image");
    print(line);
    vi.runAllTimers();
    expect(lines()).toEqual([expect.stringContaining(`unsupported/invalid CD image\n${line}`)]);
  });

  it("gives them when the PlayStation 2 core cannot read the disc", async () => {
    const { frameConsole } = await openCore("info", { core: PS2_CORE });
    (frameConsole as unknown as { log: Print }).log(
      "[tabstationtoo] \u001b[31m\u001b[1m[    4.0506] Failed to get ELF name: Failed to read sector LSN #40\u001b[0m",
    );
    vi.runAllTimers();
    expect(lines()).toEqual([expect.stringContaining("Failed to get ELF name: Failed to read sector LSN #40")]);
  });

  it("keeps the first problems and the latest ones", async () => {
    const { print, window } = await openCore("info");
    for (let line = 0; line < 100; line += 1) print(`[libretro ERROR] fault ${line}`);
    window.__romWeaverReportCoreProblems?.();
    const faults = (records[0]?.message ?? "").split("\n").slice(1);
    expect(faults).toHaveLength(40);
    expect(faults[0]).toBe("[libretro ERROR] fault 0");
    expect(faults[9]).toBe("[libretro ERROR] fault 9");
    expect(faults[10]).toBe("[libretro ERROR] fault 70");
    expect(faults.at(-1)).toBe("[libretro ERROR] fault 99");
  });
});

describe("a core that prints without end", () => {
  it("keeps room for warnings and errors when its trace lines use up the rest", async () => {
    const { print } = await openCore("trace");
    for (let line = 0; line < 1000; line += 1) print(`[libretro DEBUG] Read file: offset=${line}`);
    print("[libretro ERROR] memory fault");
    expect(lines()).toHaveLength(603);
    expect(lines().slice(-2)).toEqual([
      "warn emulator:nes: The core printed too much. The log leaves out 399 lines.",
      "error emulator:nes: [libretro ERROR] memory fault",
    ]);
  });

  it("has its repeated lines counted", async () => {
    const { print } = await openCore("debug");
    for (let time = 0; time < 250; time += 1) print("[libretro WARN] bad access");
    expect(lines()).toEqual([
      "warn emulator:nes: [libretro WARN] bad access",
      "warn emulator:nes: [libretro WARN] bad access (10 times)",
      "warn emulator:nes: [libretro WARN] bad access (100 times)",
    ]);
  });

  it("fills only a part of the app log, which then goes on with the latest lines", async () => {
    const { print } = await openCore("debug");
    for (let line = 0; line < 5000; line += 1) print(`[libretro ERROR] IllegalOpcode at PC=${line}`);
    expect(records).toHaveLength(800);
    vi.advanceTimersByTime(1000);
    print("[libretro ERROR] the last line");
    expect(lines().slice(-2)).toEqual([
      "warn emulator:nes: The core printed too much. The log leaves out 4200 lines.",
      "error emulator:nes: [libretro ERROR] the last line",
    ]);
  });

  it("counts only the lines that the log level shows as left out", async () => {
    const { print, window } = await openCore("debug");
    for (let line = 0; line < 1000; line += 1) {
      print(`[libretro ERROR] IllegalOpcode at PC=${line}`);
      print(`[libretro DEBUG] step ${line}`);
    }
    window.__romWeaverReportCoreProblems?.();
    expect(lines().at(-1)).toBe("warn emulator:nes: The core printed too much. The log leaves out 200 lines.");
  });

  it("still has the line that ends the game, and the number of lines left out", async () => {
    const { print, window } = await openCore("debug");
    for (let line = 0; line < 1000; line += 1) print(`[libretro ERROR] IllegalOpcode at PC=${line}`);
    print("Aborted(unreachable)");
    print("[libretro ERROR] one more line");
    window.__romWeaverReportCoreProblems?.();
    expect(lines().slice(800)).toEqual([
      "warn emulator:nes: The core printed too much. The log leaves out 200 lines.",
      "error emulator:nes: Aborted(unreachable)",
      "warn emulator:nes: The core printed too much. The log leaves out 1 lines.",
    ]);
  });
});

it("logs a picture that the browser took away", async () => {
  const { events, frameConsole } = await openCore("info");
  events.get("webglcontextlost")?.();
  expect(frameConsole.warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("WebGL context lost"));
});

it("is part of each player, after its settings and before the loader", () => {
  const html = createEmulatorDocument("/data/", "blob:game", "game.nes", "nes");
  const script = html.indexOf("__romWeaverCoreLog");
  expect(script).toBeGreaterThan(html.indexOf("EJS_gameUrl ="));
  expect(script).toBeLessThan(html.indexOf("loader.js"));
});
