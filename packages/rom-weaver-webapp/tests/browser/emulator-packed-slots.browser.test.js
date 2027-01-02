import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { server } from "vitest/browser";
import { addEntry, disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import {
  deleteEmulatorSave,
  listEmulatorStateSlots,
  readEmulatorStateSlot,
  saveEmulatorStateSlot,
} from "../../src/storage/browser/emulator-saves.ts";
import { PACK_FROM_BYTES } from "../../src/storage/browser/emulator-packed-states.ts";
import { showPlayer } from "./emulator-core-controls.js";
import { buildN64Rom, buildPspElf } from "./emulator-core-fixtures.js";

const ID = "e".repeat(40);
const DATABASE = "rom-weaver-emulator-saves";

beforeEach(showPlayer);

afterEach(async () => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  await deleteEmulatorSave(ID);
});

const currentPlayer = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const gameCubeDol = async () => {
  const base64 = await server.commands.readFile("vendor/test-roms/gxtest.dol", "base64");
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
};

const MARK = new TextEncoder().encode("rom-weaver-mark!");

const indexOfBytes = (bytes, part) => {
  for (let at = bytes.indexOf(part[0]); at >= 0; at = bytes.indexOf(part[0], at + 1)) {
    if (part.every((byte, index) => bytes[at + index] === byte)) return at;
  }
  return -1;
};

/**
 * Writes the mark into the three longest runs of zeros: console memory that the test program leaves alone. The run at
 * the end of a state can be room that the core did not fill, which no load reads.
 */
const markUnusedMemory = (state) => {
  const runs = [];
  let start = 0;
  for (let at = 0; at < state.length - 8; at += 1) {
    if (state[at] === 0) continue;
    if (at - start > 1024) runs.push({ at: start, length: at - start });
    start = at + 1;
  }
  expect(runs.length).toBeGreaterThan(0);
  runs.sort((left, right) => right.length - left.length);
  for (const { at, length } of runs.slice(0, 3)) state.set(MARK, at + Math.floor(length / 2));
};

/** Stores slot 2 the way the app did before large states were packed. */
const storeUnpacked = async (data) => {
  await saveEmulatorStateSlot({ data: new Uint8Array(16), gameId: ID, gameName: ID, label: "before", slot: 2 });
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise((resolve, reject) => {
    const transaction = database.transaction("state-slots", "readwrite");
    const states = transaction.objectStore("state-slots");
    states.getAllKeys().onsuccess = ({ target }) => {
      const key = target.result.find((name) => name.startsWith(`${ID}/2/`) && !name.endsWith("#thumbnail"));
      states.put({ data }, key);
    };
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
  database.close();
};

const loadSlot = (slot) =>
  currentPlayer().postMessage(
    { command: "load-state", gameId: ID, kind: "player-command", source: "rom-weaver-emulator", value: slot },
    "*",
  );

const expectMarkInGame = async () => {
  const readState = () => currentPlayer().EJS_emulator.gameManager.getState();
  await expect.poll(() => indexOfBytes(readState(), MARK), { interval: 1000, timeout: 30_000 }).toBeGreaterThan(0);
};

// A state marked in the console's memory shows that Load brings that memory back.
test.each([
  ["dolphin", "gxtest.dol", gameCubeDol],
  ["psp", "loop.elf", buildPspElf],
  ["n64", "loop.z64", buildN64Rom],
])(
  "Save stores a large %s state packed, and Load returns to it",
  async (core, fileName, build) => {
    const rom = new File([await build()], fileName);
    addEntry({ id: core, blob: rom, checksum: ID, core, fileName, sizeBytes: rom.size, source: "local" });
    render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
    await expect.poll(() => currentPlayer()?.__romWeaverGameStarted, { timeout: 90_000 }).toBe(true);
    await pause(4000);

    fireEvent.click(screen.getByRole("button", { hidden: true, name: /^Save/ }));
    await expect.poll(async () => (await listEmulatorStateSlots(ID)).length, { timeout: 30_000 }).toBe(1);
    const [stored] = await listEmulatorStateSlots(ID);
    expect(stored.size).toBeLessThan(PACK_FROM_BYTES);
    const state = await readEmulatorStateSlot(ID, 1);
    expect(state.length).toBeGreaterThan(PACK_FROM_BYTES);
    expect(new TextDecoder().decode(state.subarray(0, 7))).toBe("RASTATE");

    markUnusedMemory(state);
    // Chromium stores no value over 127 MB, so no GameCube state was ever stored unpacked there.
    if (core === "dolphin")
      await saveEmulatorStateSlot({ data: state, gameId: ID, gameName: ID, label: "marked", slot: 2 });
    else await storeUnpacked(state);
    loadSlot(2);
    await expectMarkInGame();
    loadSlot(1);
    await expect
      .poll(() => indexOfBytes(currentPlayer().EJS_emulator.gameManager.getState(), MARK), {
        interval: 1000,
        timeout: 30_000,
      })
      .toBe(-1);

    await saveEmulatorStateSlot({ data: state, gameId: ID, gameName: ID, label: "marked", slot: 3 });
    const packed = (await listEmulatorStateSlots(ID)).find(({ slot }) => slot === 3);
    expect(packed.size).toBeLessThan(PACK_FROM_BYTES);
    loadSlot(3);
    await expectMarkInGame();
  },
  170_000,
);
