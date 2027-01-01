import { createContext, runInContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { PS2_CORE } from "../../src/public/react/components/emulatorjs.ts";
import { createRefusedGameScript } from "../../src/public/react/components/emulator-refused-game-script.ts";

type Print = (text: string) => void;
type Module = { callMain: (args: string[]) => unknown; pauseMainLoop: () => void };
type Runtime = (options: { print?: Print; printErr?: Print }) => Promise<Module>;

const REFUSAL = "[ERROR] [Content] Failed to load content.";

/** Starts a core that prints `lines` while it loads the game. */
const openCore = async (lines: string[], { logged = false } = {}) => {
  const getCoreOptions = vi.fn(() => "crash");
  const window: Record<string, unknown> & { EJS_Runtime?: Runtime } = {
    __romWeaverLogsCore: logged,
    EJS_emulator: { gameManager: { getCoreOptions } },
  };
  runInContext(createRefusedGameScript("nes"), createContext({ console, window }));
  const files = { config: "audio_latency = 64\n" };
  const FS = {
    readFile: () => files.config,
    writeFile: (_path: string, text: string) => {
      files.config = text;
    },
  };
  const print = vi.fn();
  const pauseMainLoop = vi.fn();
  const native = vi.fn();
  window.EJS_Runtime = (options) =>
    Promise.resolve({
      FS,
      callMain: (args: string[]) => {
        native(args);
        for (const line of lines) options.printErr?.(line);
        return 0;
      },
      pauseMainLoop,
    });
  const module = await window.EJS_Runtime({ print, printErr: print });
  return { files, getCoreOptions, module, native, pauseMainLoop, print, window };
};

describe("a game that the core refuses", () => {
  it("fails its start before EmulatorJS asks the empty core for anything", async () => {
    const { getCoreOptions, module, pauseMainLoop, print, window } = await openCore([REFUSAL]);
    expect(() => module.callMain(["/game.nes"])).toThrow("The core refused the game");
    expect(window.__romWeaverGameRefused).toBe(true);
    expect(pauseMainLoop).toHaveBeenCalledOnce();
    expect(print).toHaveBeenCalledWith(REFUSAL);
    const { gameManager } = window.EJS_emulator as { gameManager: { getCoreOptions: () => string } };
    expect(gameManager.getCoreOptions()).toBe("");
    expect(getCoreOptions).not.toHaveBeenCalled();
  });

  it("is found without the core log, which then prints only errors", async () => {
    const { files, module, native } = await openCore([]);
    module.callMain(["/game.nes"]);
    expect(native).toHaveBeenCalledWith(["-v", "/game.nes"]);
    expect(files.config).toBe("audio_latency = 64\nfrontend_log_level = 3\nlibretro_log_level = 3\n");
  });

  it("leaves the log levels to the core log when that is on", async () => {
    const { files, module } = await openCore([], { logged: true });
    module.callMain(["-v", "/game.nes"]);
    expect(files.config).toBe("audio_latency = 64\n");
  });
});

it("lets a game that loads start as before", async () => {
  const { module, pauseMainLoop, window } = await openCore(["[WARN] odd mapper"]);
  expect(module.callMain(["/game.nes"])).toBe(0);
  expect(window.__romWeaverGameRefused).toBeUndefined();
  expect(pauseMainLoop).not.toHaveBeenCalled();
});

it.each(["3ds", "dolphin", "gba", "psx", PS2_CORE])("leaves %s, whose empty core does not crash, as it was", (core) => {
  expect(createRefusedGameScript(core)).toBe("");
});
