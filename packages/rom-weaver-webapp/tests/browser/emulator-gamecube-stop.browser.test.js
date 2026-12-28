import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { server } from "vitest/browser";
import { addEntry, disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { showPlayer } from "./emulator-core-controls.js";

beforeEach(showPlayer);

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
});

const currentPlayer = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The console's own main memory, as the core holds it. */
const systemRam = (player) => {
  const core = player.EJS_emulator.gameManager.Module;
  const name = core.stringToNewUTF8("RETRO_MEMORY_SYSTEM_RAM");
  const [size, address] = core.UTF8ToString(core._get_memory_data(name)).split("|").map(Number);
  core._free(name);
  return core.HEAPU8.subarray(address, address + size);
};

// Far above what the test program uses, and below the picture buffers at the top.
const MARK_AT = 0x00c00000;
const MARK = new TextEncoder().encode("rom-weaver-mark!");
const readMark = () => Array.from(systemRam(currentPlayer()).slice(MARK_AT, MARK_AT + MARK.length));

// A GameCube state is about 150 MB, so Stop keeps it compressed. A mark written into the console's memory shows that
// Resume brings that memory back.
test("Stop on a GameCube game keeps its place, and Resume returns to it", async () => {
  const base64 = await server.commands.readFile("vendor/test-roms/gxtest.dol", "base64");
  const rom = new File([Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))], "gxtest.dol");
  const checksum = "d".repeat(40);
  addEntry({
    id: "gc",
    blob: rom,
    checksum,
    core: "dolphin",
    fileName: rom.name,
    sizeBytes: rom.size,
    source: "local",
  });
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  await expect.poll(() => currentPlayer()?.__romWeaverGameStarted, { timeout: 90_000 }).toBe(true);
  await pause(5000);
  // Restart and Load take no state from this core: it takes too long to compress for their Undo.
  expect(currentPlayer().__romWeaverTakeStopState()).toBeNull();
  systemRam(currentPlayer()).set(MARK, MARK_AT);

  const started = performance.now();
  const { data } = currentPlayer().__romWeaverPackStopState();
  const packed = await data;
  console.log(`GameCube state: ${packed.byteLength} bytes compressed in ${Math.round(performance.now() - started)} ms`);
  // Chromium refuses to store a value over 127 MB.
  expect(packed.byteLength).toBeLessThan(127 * 1024 * 1024);

  fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
  await expect.poll(() => document.querySelector(".emulator-stopped"), { timeout: 60_000 }).not.toBeNull();
  expect(currentPlayer()).toBeFalsy();
  const view = within(document.querySelector(".emulator-stopped"));
  fireEvent.click(view.getByRole("button", { hidden: true, name: "Resume" }));
  await expect.poll(() => currentPlayer()?.__romWeaverGameStarted, { timeout: 90_000 }).toBe(true);
  await expect.poll(readMark, { interval: 500, timeout: 60_000 }).toEqual(Array.from(MARK));
}, 300_000);
