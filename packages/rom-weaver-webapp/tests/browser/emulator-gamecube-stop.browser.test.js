import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { server } from "vitest/browser";
import { addEntry, disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { deleteEmulatorSave, saveEmulatorStopState } from "../../src/storage/browser/emulator-saves.ts";
import { showPlayer } from "./emulator-core-controls.js";

beforeEach(showPlayer);

const saveIds = [];

const unmount = () => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
};

afterEach(async () => {
  unmount();
  for (const id of saveIds.splice(0)) await deleteEmulatorSave(id);
});

const currentPlayer = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const stoppedView = () => document.querySelector(".emulator-stopped");

const pipe = async (bytes, stream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const unpack = (bytes) => pipe(bytes, new DecompressionStream("gzip"));

const indexOfBytes = (bytes, part) => {
  for (let at = bytes.indexOf(part[0]); at >= 0; at = bytes.indexOf(part[0], at + 1)) {
    if (part.every((byte, index) => bytes[at + index] === byte)) return at;
  }
  return -1;
};

const MARK = new TextEncoder().encode("rom-weaver-mark!");

/**
 * The middle of the longest run of zeros inside a state: console memory that the test program leaves alone. The run at
 * the end is room the core asked for and did not fill, which no load reads.
 */
const unusedMemory = (state) => {
  let longest = { at: 0, length: 0 };
  let start = 0;
  // The last eight bytes are the "END " block, so the unfilled room ends just before them.
  for (let at = 0; at < state.length - 8; at++) {
    if (state[at] === 0) continue;
    if (at - start > longest.length) longest = { at: start, length: at - start };
    start = at + 1;
  }
  expect(longest.length).toBeGreaterThan(1024 * 1024);
  return longest.at + Math.floor(longest.length / 2);
};

const mountPlayer = (rom) => {
  addEntry({
    id: "gc",
    blob: rom,
    checksum: "d".repeat(40),
    core: "dolphin",
    fileName: rom.name,
    sizeBytes: rom.size,
    source: "local",
  });
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
};

const resume = async () => {
  await expect.poll(stoppedView, { timeout: 60_000 }).not.toBeNull();
  fireEvent.click(within(stoppedView()).getByRole("button", { hidden: true, name: "Resume" }));
  await expect.poll(() => currentPlayer()?.__romWeaverGameStarted, { timeout: 90_000 }).toBe(true);
};

// A GameCube state is about 150 MB, so Stop keeps it compressed. A mark written into the console's memory, in the
// stored state, shows that Resume brings that memory back.
test("Stop on a GameCube game keeps its place, and Resume returns to it", async () => {
  const base64 = await server.commands.readFile("vendor/test-roms/gxtest.dol", "base64");
  const dol = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  const rom = new File([dol], "gxtest.dol");
  mountPlayer(rom);
  await expect.poll(() => currentPlayer()?.__romWeaverGameStarted, { timeout: 90_000 }).toBe(true);
  await pause(5000);
  // Restart and Load take no state from this core: it takes too long to compress for their Undo.
  expect(currentPlayer().__romWeaverTakeStopState()).toBeNull();

  const { data, gameName, gameLabel } = currentPlayer().__romWeaverPackStopState();
  saveIds.push(gameName);
  const packed = await data;
  // Chromium refuses to store a value over 127 MB.
  expect(packed.byteLength).toBeLessThan(127 * 1024 * 1024);
  const state = await unpack(packed);
  expect(new TextDecoder().decode(state.subarray(0, 7))).toBe("RASTATE");

  fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
  await resume();
  // The in-game save and then the place are both back.
  await expect.poll(() => currentPlayer()?.__romWeaverCanStop(), { timeout: 60_000 }).toBe(true);

  // Stop again, then put a marked state where Stop stored its own, and come back to the game as after a reload.
  fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
  await expect.poll(stoppedView, { timeout: 60_000 }).not.toBeNull();
  // Temporary: resumes from storage three times and says each time whether the mark came back, and what was printed.
  state.set(MARK, unusedMemory(state));
  unmount();
  const crafted = await pipe(state, new CompressionStream("gzip"));
  for (let round = 0; round < 3; round++) {
    await saveEmulatorStopState({ data: crafted, gameId: gameName, gameName, label: gameLabel });
    mountPlayer(rom);
    const notes = [];
    const started = performance.now();
    let hooked;
    const hook = setInterval(() => {
      const frame = currentPlayer();
      const emulator = frame?.EJS_emulator;
      if (!emulator || hooked === frame) return;
      hooked = frame;
      emulator.debug = true;
      const note = (text) => {
        if (!/dolphin-perf/.test(text) && /state|sram|save|reset|restart|fail|error|warn/i.test(text))
          notes.push(`${Math.round(performance.now() - started)} ${text.slice(0, 160)}`);
      };
      for (const level of ["log", "warn", "error"]) {
        const print = frame.console[level].bind(frame.console);
        frame.console[level] = (...parts) => {
          note(parts.map((part) => String(part?.message ?? part)).join(" "));
          print(...parts);
        };
      }
      frame.addEventListener("message", (event) => {
        const manager = frame.EJS_emulator.gameManager;
        notes.push(
          `${Math.round(performance.now() - started)} got ${event.data?.kind} at frame ${manager?.getFrameNum()}`,
        );
      });
    }, 20);
    await resume();
    await pause(15_000);
    clearInterval(hook);
    const taken = currentPlayer().__romWeaverPackStopState();
    const found = taken ? indexOfBytes(await unpack(await taken.data), MARK) : "none";
    // A second load into the same running player, to say whether only the first one is lost.
    let again = "not needed";
    if (found === -1) {
      const frame = currentPlayer();
      frame.postMessage({ source: "rom-weaver-emulator", gameId: gameName, kind: "load-state", data: crafted }, "*");
      await pause(10_000);
      again = indexOfBytes(await unpack(await frame.__romWeaverPackStopState().data), MARK);
    }
    const said = notes
      .filter((entry) => / got |\[State\]|savestate|game\.state|serializ|\[libretro ERROR|unserial/i.test(entry))
      .slice(-24);
    console.log(`PROBE round ${round} found=${found} again=${again} ${JSON.stringify(said)}`);
    expect.soft(found, `round ${round}`).toBeGreaterThan(0);
    unmount();
  }
}, 420_000);
