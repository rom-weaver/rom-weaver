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
  const Module = {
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
        if (answer === "done" && name === "pcsx2web_save_state") files.set(path, SAVED);
        if (answer === "done" && name === "pcsx2web_load_state") loaded.push([...(files.get(path) ?? [])]);
        result = (((result >> 1) + 1) << 1) | (answer === "done" ? 1 : 0);
      });
      return 0;
    }),
  };
  const folders = new Set<string>();
  const window = { EJS_emulator: { gameManager: { Module } } } as unknown as { __romWeaverOwnStates: OwnStates };
  runInNewContext(PS2_STATE_SCRIPT, {
    performance: { now: () => now },
    setTimeout: (callback: () => void, ms: number) => {
      now += ms;
      setTimeout(callback);
    },
    window,
  });
  return {
    files,
    loaded,
    ownStates: window.__romWeaverOwnStates,
    setState: (value: number) => {
      state = value;
    },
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

  it("runs only in the core's running state", () => {
    const { ownStates, setState } = startCore();
    expect(ownStates.isRunning()).toBe(true);
    setState(1);
    expect(ownStates.isRunning()).toBe(false);
  });
});
