import { createContext, runInContext, runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";

const ORIGIN = "https://roms.example.test";

/** Runs the player frame's script that repeats its problems on the page's console, which the app log records. */
const openFrame = (options: Parameters<typeof createEmulatorDocument>[4] = {}) => {
  const html = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.nes", "nes", options);
  const start = html.lastIndexOf("(() => {", html.indexOf("'[emulator] '"));
  expect(start).toBeGreaterThan(-1);
  const page = { error: vi.fn(), warn: vi.fn() };
  const frame = { error: vi.fn(), log: vi.fn(), warn: vi.fn() };
  const frameConsole = { ...frame };
  const listeners = new Map<string, (event: unknown) => void>();
  runInNewContext(html.slice(start, html.indexOf("</script>", start)), {
    console: frameConsole,
    window: {
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
      parent: { console: page, location: { origin: ORIGIN } },
    },
  });
  const lines = (level: "error" | "warn") => page[level].mock.calls.map(([line]) => line as string);
  return {
    console: frameConsole,
    fire: (type: string, event: unknown) => listeners.get(type)?.(event),
    frame,
    lines,
    page,
  };
};

describe("the problems of a player's frame", () => {
  it.each([{}, { headless: true }])("reach the page's console and stay on the frame's own (%o)", (options) => {
    const player = openFrame(options);
    const reason = new Error("quota");
    player.console.warn("Could not save the state", reason);
    player.console.error("Could not load the state", "bad size");
    player.console.log("a core's own chatter");

    expect(player.lines("warn")).toEqual([
      expect.stringMatching(/^\[emulator\] Could not save the state Error: quota/),
    ]);
    expect(player.lines("error")).toEqual(["[emulator] Could not load the state bad size"]);
    expect(player.frame.warn).toHaveBeenCalledExactlyOnceWith("Could not save the state", reason);
    expect(player.frame.error).toHaveBeenCalledOnce();
  });

  it("include uncaught errors and rejections", () => {
    const player = openFrame();
    player.fire("error", { error: new TypeError("no module"), message: "Uncaught TypeError: no module" });
    player.fire("error", { error: null, message: "Script error." });
    player.fire("unhandledrejection", { reason: { errno: 28 } });
    expect(player.lines("error")).toEqual([
      expect.stringMatching(/^\[emulator\] Uncaught TypeError: no module/),
      "[emulator] Uncaught Script error.",
      '[emulator] Unhandled rejection: {"errno":28}',
    ]);
  });

  it("include what the settings script warns about and throws", () => {
    const html = createEmulatorDocument("/emulatorjs/data/", "blob:game", "game.sfc", "snes", {
      msu1Files: { "/game.msu": "blob:gone" },
    });
    const page = { error: vi.fn(), warn: vi.fn() };
    const listeners = new Map<string, (event: unknown) => void>();
    const audioSession = {
      set type(_value: string) {
        throw new Error("audio denied");
      },
    };
    const context = createContext({
      console: { error: vi.fn(), log: vi.fn(), warn: vi.fn() },
      navigator: { audioSession, maxTouchPoints: 0 },
      window: {
        addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
        parent: { __romWeaverEmulatorGames: new Map(), console: page, location: { origin: ORIGIN } },
      },
    });
    // In the document's order. As in a browser, a throw is an `error` event for the listeners added before it.
    for (const [, script = ""] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      try {
        runInContext(script, context);
      } catch (error) {
        listeners.get("error")?.({ error });
        break;
      }
    }

    expect(page.warn.mock.calls).toEqual([
      [expect.stringMatching(/^\[emulator\] Could not configure the EmulatorJS audio session Error: audio denied/)],
    ]);
    expect(page.error.mock.calls).toEqual([
      // `vm` puts the source line ahead of the message in the stack.
      [expect.stringMatching(/^\[emulator\] Uncaught [\s\S]*Error: Missing MSU-1 file: \/game\.msu/)],
    ]);
  });

  it.each([
    [{ message: "worker died" }, "worker died"],
    [{ message: "no space", name: "QuotaExceededError" }, "QuotaExceededError: no space"],
  ])("include the message of an object without a stack (%o)", (value, text) => {
    const player = openFrame();
    player.console.error("Failed", value);
    expect(player.lines("error")).toEqual([`[emulator] Failed ${text}`]);
  });

  it("keep the rest of a line when one value cannot be read", () => {
    const player = openFrame();
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    player.console.error("Failed", loop, 1n, { size: 1n }, "at boot");
    expect(player.lines("error")).toEqual(["[emulator] Failed [unreadable] [unreadable] [unreadable] at boot"]);
  });

  it("keep the message of an error whose stack leaves it out", () => {
    const player = openFrame();
    player.console.error("Failed", Object.assign(new Error("out of memory"), { stack: "run@game.js:1:2" }));
    expect(player.lines("error")).toEqual(["[emulator] Failed Error: out of memory\nrun@game.js:1:2"]);
  });

  it("leave out the site's address and file contents", () => {
    const player = openFrame();
    player.console.error(`Failed to fetch ${ORIGIN}/emulatorjs/data/core.data`, { file: new Uint8Array(4096) });
    expect(player.lines("error")).toEqual([
      '[emulator] Failed to fetch /emulatorjs/data/core.data {"file":"[4096 bytes]"}',
    ]);
  });

  it("do not flood the log when a line repeats", () => {
    const player = openFrame();
    for (let time = 0; time < 250; time += 1) player.console.warn("bad opcode");
    expect(player.lines("warn")).toEqual([
      "[emulator] bad opcode",
      "[emulator] bad opcode (10 times)",
      "[emulator] bad opcode (100 times)",
    ]);
    expect(player.frame.warn).toHaveBeenCalledTimes(250);
  });

  it("stop after many different lines, and say so once", () => {
    const player = openFrame();
    for (let line = 0; line < 300; line += 1) player.console.warn(`bad address ${line}`);
    const lines = player.lines("warn");
    expect(lines).toHaveLength(201);
    expect(lines.at(-2)).toBe("[emulator] bad address 199");
    expect(lines.at(-1)).toBe("[emulator] The player reported more problems. The log leaves them out.");
  });

  it("do not stop the player when the page cannot take them", () => {
    const player = openFrame();
    player.page.error.mockImplementation(() => {
      throw new Error("log full");
    });
    expect(() => player.console.error("Failed")).not.toThrow();
    expect(player.frame.error).toHaveBeenCalledOnce();
  });
});
