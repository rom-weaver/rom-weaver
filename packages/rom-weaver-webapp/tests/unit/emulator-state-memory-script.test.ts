import { createContext, runInContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";
import { FREE_READ_STATES_SCRIPT } from "../../src/public/react/components/emulator-state-memory-script.ts";

const STATE = [7, 8, 9];
const ADDRESS = 16;

type Core = {
  EmulatorJSGetState?: () => Uint8Array;
  HEAPU8: Uint8Array;
  UTF8ToString: (text: string) => string;
  _free: (address: number) => void;
  _save_state_info: () => string;
};
type PlayerWindow = { EJS_Runtime?: (options: object) => Promise<Core> };

/** Starts a core that answers each state request with `info`, as EmulatorJS's loader does. */
const startCore = async (
  info = `${STATE.length}|${ADDRESS}|1`,
  core: Partial<Core> = {},
  window: PlayerWindow = {},
) => {
  runInContext(FREE_READ_STATES_SCRIPT, createContext({ console, window }));
  const heap = new Uint8Array(64);
  heap.set(STATE, ADDRESS);
  const free = vi.fn(() => {
    heap.fill(0, ADDRESS, ADDRESS + STATE.length);
  });
  const original = vi.fn(() => new Uint8Array());
  window.EJS_Runtime = () =>
    Promise.resolve({
      _free: free,
      _save_state_info: () => info,
      EmulatorJSGetState: original,
      HEAPU8: heap,
      UTF8ToString: (text) => text,
      ...core,
    });
  return { free, module: await window.EJS_Runtime({}), original };
};

describe("the memory of a save state", () => {
  it("is freed by its address after the state is copied", async () => {
    const { free, module, original } = await startCore();
    const first = module.EmulatorJSGetState?.();
    expect(Array.from(first ?? [])).toEqual(STATE);
    expect(free.mock.calls).toEqual([[ADDRESS]]);
    expect(original).not.toHaveBeenCalled();
  });

  it("is not freed when the core gives no state", async () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { free, module } = await startCore("Size is zero||0");
    expect(() => module.EmulatorJSGetState?.()).toThrow("Size is zero");
    expect(free).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith("Failed to save state!", "Size is zero");
    report.mockRestore();
  });

  it("stays with a core that has no function of its own for it", async () => {
    const { module } = await startCore(undefined, { EmulatorJSGetState: undefined });
    expect(module.EmulatorJSGetState).toBeUndefined();
  });

  it("keeps a hook that an earlier script set on the core", async () => {
    let runtime: PlayerWindow["EJS_Runtime"];
    const window = Object.defineProperty({} as PlayerWindow, "EJS_Runtime", {
      configurable: true,
      get: () => runtime,
      set: (value: NonNullable<PlayerWindow["EJS_Runtime"]>) => {
        runtime = async (options) => Object.assign(await value(options), { hooked: true });
      },
    });
    const { free, module } = await startCore(undefined, {}, window);
    module.EmulatorJSGetState?.();
    expect(module).toMatchObject({ hooked: true });
    expect(free).toHaveBeenCalledOnce();
  });
});

/** Runs a real PlayStation 2 player's hook on a core with no state function, as EmulatorJS 4.2.3 built it. */
const startOldCore = (info: string) => {
  const html = createEmulatorDocument("/data/", "blob:game", "game", "tabstationtoo", { headless: true });
  const script =
    [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
      .map((match) => match[1])
      .find((text) => text?.includes("addStateSaving")) ?? "";
  const window: { EJS_emulator?: object } = {};
  runInContext(script, createContext({ console, window }));
  const heap = new Uint8Array(64);
  heap.set(STATE, ADDRESS);
  const module: { EmulatorJSGetState?: () => Uint8Array; HEAPU8: Uint8Array; cwrap: () => () => string } = {
    cwrap: () => () => info,
    HEAPU8: heap,
  };
  let loadSaves: (() => void) | undefined;
  window.EJS_emulator = {
    gameManager: { Module: module },
    on: (_event: string, listener: () => void) => {
      loadSaves = listener;
    },
  };
  loadSaves?.();
  return module;
};

describe("a core built for EmulatorJS 4.2.3", () => {
  it("gives a copy of the state it still owns", () => {
    const module = startOldCore(`${STATE.length}|${ADDRESS}|1`);
    expect(Array.from(module.EmulatorJSGetState?.() ?? [])).toEqual(STATE);
  });

  it("reports why it gave no state", () => {
    const module = startOldCore("Size is zero||0");
    expect(() => module.EmulatorJSGetState?.()).toThrow("Size is zero");
  });
});
