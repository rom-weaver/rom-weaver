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
  // Temporary: marks the eight longest zero runs, to say which a load brings back.
  const runs = [];
  for (let at = 0, start = 0; at < state.length - 8; at++) {
    if (state[at] === 0) continue;
    if (at - start > 4096) runs.push([start, at - start]);
    start = at + 1;
  }
  runs.sort((a, b) => b[1] - a[1]);
  const marks = runs.slice(0, 8).map(([at, length]) => at + Math.floor(length / 2));
  const places = marks.map((at, index) => {
    const own = new TextEncoder().encode(`mark-number-${index}!`);
    state.set(own, at);
    return own;
  });
  const kinds = [];
  window.addEventListener("message", (event) => {
    if (event.data?.source === "rom-weaver-emulator") kinds.push(event.data.kind);
  });
  state.set(MARK, unusedMemory(state));
  unmount();
  await saveEmulatorStopState({
    data: await pipe(state, new CompressionStream("gzip")),
    gameId: gameName,
    gameName,
    label: gameLabel,
  });
  mountPlayer(rom);
  await resume();
  await pause(20_000);
  {
    const after = await unpack(await currentPlayer().__romWeaverPackStopState().data);
    const found = places.map((own, index) => `${runs[index][0]}+${runs[index][1]}:${indexOfBytes(after, own)}`);
    console.log(`PROBE size=${state.length}/${after.length} up=${kinds.join(",")} found=${found.join(" ")}`);
  }
  await expect
    .poll(
      async () => {
        const taken = currentPlayer()?.__romWeaverPackStopState();
        return taken ? indexOfBytes(await unpack(await taken.data), MARK) : -1;
      },
      { interval: 1000, timeout: 90_000 },
    )
    .toBeGreaterThan(0);
}, 420_000);
