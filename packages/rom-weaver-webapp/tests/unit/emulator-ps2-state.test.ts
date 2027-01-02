import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { PS2_STATE_SCRIPT } from "../../src/public/react/components/emulator-ps2-state.ts";

type OwnStates = {
  isRunning: () => boolean;
  load: (bytes: Uint8Array) => Promise<void>;
  take: () => Promise<Uint8Array>;
};

const SAVED = new Uint8Array([8, 9]);

/** Runs the script against a fake core. `answer` is what its thread does with a request, a moment after the call. */
const startCore = ({ accepts = true, answer = "done" as "done" | "refused" | "silent" } = {}) => {
  const files = new Map<string, Uint8Array>();
  const loaded: number[][] = [];
  let now = 0;
  let state = 2;
  let result = 1;
  // The game writes its card for this many more polls. Polls pass only while it runs.
  let cardPolls = 0;
  const emulator = {
    paused: false,
    play: () => {
      emulator.paused = false;
    },
    pause: () => {
      emulator.paused = true;
    },
  };
  const volume = { value: 0.5 };
  const simulateInput = vi.fn();
  const functions = { simulateInput };
  const Module = {
    AL: { currentCtx: { sources: [{ gain: { gain: volume } }] } },
    HEAPU8: new Uint8Array(1),
    _pcsx2web_memcard_status: () => 0,
    FS: {
      analyzePath: (path: string) => ({ exists: path === "/states" ? folders.has(path) : files.has(path) }),
      mkdir: (path: string) => folders.add(path),
      readFile: (path: string) => files.get(path),
      unlink: (path: string) => files.delete(path),
      writeFile: (path: string, bytes: Uint8Array) => files.set(path, bytes),
    },
    _pcsx2web_state: () => state,
    _pcsx2web_state_result: () => result,
    ccall: vi.fn((name: string, _returns: string, _types: string[], [path]: [string]) => {
      if (!accepts) return 1;
      if (answer === "silent") return 0;
      setTimeout(() => {
        const busy = cardPolls > 0;
        if (busy) answer = "refused";
        if (answer === "done" && name === "pcsx2web_save_state") files.set(path, SAVED);
        if (answer === "done" && name === "pcsx2web_load_state") loaded.push([...(files.get(path) ?? [])]);
        result = (((result >> 1) + 1) << 1) | (answer === "done" ? 1 : 0);
      });
      return 0;
    }),
  };
  const folders = new Set<string>();
  const window = { EJS_emulator: Object.assign(emulator, { gameManager: { functions, Module } }) } as unknown as {
    __romWeaverHoldsPicture?: boolean;
    __romWeaverOwnStates: OwnStates;
  };
  runInNewContext(PS2_STATE_SCRIPT, {
    performance: { now: () => now },
    setTimeout: (callback: () => void, ms: number) => {
      now += ms;
      if (cardPolls > 0 && !emulator.paused) cardPolls -= 1;
      Module.HEAPU8[0] = cardPolls > 0 ? 1 : 0;
      setTimeout(callback);
    },
    window,
  });
  return {
    emulator,
    functions,
    simulateInput,
    volume,
    writeCard: (polls: number) => {
      cardPolls = polls;
      Module.HEAPU8[0] = 1;
    },
    files,
    loaded,
    ownStates: window.__romWeaverOwnStates,
    setState: (value: number) => {
      state = value;
    },
    window,
  };
};

describe("the PlayStation 2 core's own states", () => {
  it("takes a state, and leaves no file behind", async () => {
    const { files, ownStates } = startCore();
    expect(await ownStates.take()).toBe(SAVED);
    expect(files.size).toBe(0);
  });

  it("loads a state more than once, and leaves no file behind", async () => {
    const { files, loaded, ownStates } = startCore();
    await ownStates.load(new Uint8Array([1, 2]));
    await ownStates.load(new Uint8Array([3]));
    expect(loaded).toEqual([[1, 2], [3]]);
    expect(files.size).toBe(0);
  });

  it.each([
    { core: { accepts: false }, message: "The PS2 core is not running" },
    { core: { answer: "refused" as const }, message: "The PS2 core refused the state" },
    { core: { answer: "silent" as const }, message: "The PS2 core did not answer" },
  ])("fails with “$message”", async ({ core, message }) => {
    const { files, ownStates } = startCore(core);
    await expect(ownStates.take()).rejects.toThrow(message);
    await expect(ownStates.load(new Uint8Array([1]))).rejects.toThrow(message);
    expect(files.size).toBe(0);
  });

  it("runs a paused game until its card is written, then takes the state", async () => {
    const { emulator, ownStates, writeCard } = startCore();
    emulator.pause();
    writeCard(3);
    expect(await ownStates.take()).toBe(SAVED);
    expect(emulator.paused).toBe(true);
  });

  it("holds a friend's picture until its card is written", async () => {
    const { ownStates, window, writeCard } = startCore();
    await ownStates.take();
    expect(window.__romWeaverHoldsPicture).toBeUndefined();
    writeCard(3);
    const taken = ownStates.take();
    expect(window.__romWeaverHoldsPicture).toBe(true);
    await taken;
    expect(window.__romWeaverHoldsPicture).toBe(false);
  });

  it("runs the game without sound or buttons until its card is written", async () => {
    const { functions, ownStates, simulateInput, volume, writeCard } = startCore();
    writeCard(3);
    const taken = ownStates.take();
    expect(volume.value).toBe(0);
    // Stop releases every button.
    expect(simulateInput).toHaveBeenCalledWith(0, 0, 0);
    simulateInput.mockClear();
    functions.simulateInput(0, 0, 1);
    expect(simulateInput).not.toHaveBeenCalled();
    await taken;
    expect(volume.value).toBe(0.5);
    functions.simulateInput(0, 0, 1);
    expect(simulateInput).toHaveBeenCalledWith(0, 0, 1);
  });

  it("gives up on a game that does not stop writing its card, and gives the sound back", async () => {
    const { emulator, ownStates, volume, writeCard } = startCore();
    writeCard(Number.POSITIVE_INFINITY);
    await expect(ownStates.take()).rejects.toThrow("The PS2 game did not finish writing its memory card");
    expect(emulator.paused).toBe(true);
    expect(volume.value).toBe(0.5);
  });

  it("runs only in the core's running state", () => {
    const { ownStates, setState } = startCore();
    expect(ownStates.isRunning()).toBe(true);
    setState(1);
    expect(ownStates.isRunning()).toBe(false);
  });
});
