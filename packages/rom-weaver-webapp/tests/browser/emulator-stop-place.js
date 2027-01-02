import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { expect } from "vitest";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { readEmulatorStopState, saveEmulatorStopState } from "../../src/storage/browser/emulator-saves.ts";

// Stop and Resume on a running game. A Resume that does nothing leaves the page unchanged. So these checks mark the
// console's memory in the stored place. They then look for the mark in the game that Resume starts.

export const currentPlayer = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;
const stoppedView = () => document.querySelector(".emulator-stopped");

/** Unmounts the page and drops its games, as leaving the page does. */
export const closeGame = () => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
};

/** Waits until the player has reached its place, so that Stop takes one. */
export const reachPlace = async (timeout = 60_000) => {
  await expect.poll(() => currentPlayer()?.__romWeaverCanStop?.(), { timeout }).toBe(true);
  return currentPlayer();
};

export const stopGame = async () => {
  fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
  await expect.poll(stoppedView, { timeout: 60_000 }).not.toBeNull();
  return stoppedView();
};

/** Resume on the stopped view that a stored place opens with. */
export const resumeGame = async (timeout) => {
  await expect.poll(stoppedView, { timeout: 60_000 }).not.toBeNull();
  // The bar has a Resume button of its own, so look in the stopped view.
  fireEvent.click(within(stoppedView()).getByRole("button", { hidden: true, name: "Resume" }));
  return reachPlace(timeout);
};

const MARK = new TextEncoder().encode("rom-weaver-mark!");
const MIN_RUN = MARK.length + 8;
/** A core can own memory that no load brings back. So the mark goes to several places. */
const MARKED_RUNS = 3;

export const indexOfBytes = (bytes, part) => {
  for (let at = bytes.indexOf(part[0]); at >= 0; at = bytes.indexOf(part[0], at + 1)) {
    if (part.every((byte, index) => bytes[at + index] === byte)) return at;
  }
  return -1;
};

/** The middle of the longest runs of zeros. The test program leaves that memory alone. */
const unusedMemory = (state) => {
  const runs = [];
  let start = 0;
  // The last eight bytes are the "END " block.
  for (let at = 0; at < state.length - 8; at++) {
    if (state[at] === 0) continue;
    if (at - start >= MIN_RUN) runs.push({ at: start, length: at - start });
    start = at + 1;
  }
  expect(runs.length).toBeGreaterThan(0);
  return runs
    .sort((left, right) => right.length - left.length)
    .slice(0, MARKED_RUNS)
    .map(({ at, length }) => at + Math.floor((length - MARK.length) / 2));
};

/**
 * Resume brings back the stored place of a stopped game whose core keeps its state uncompressed. `reopen` leaves the
 * page and adds the game again.
 */
export const expectResumeReturnsToPlace = async (id, { reopen, timeout }) => {
  const place = await readEmulatorStopState(id);
  for (const at of unusedMemory(place.data)) place.data.set(MARK, at);
  await saveEmulatorStopState({ data: place.data, gameId: id, gameName: id, label: "marked" });
  reopen();
  const player = await resumeGame(timeout);
  const readState = () => player.EJS_emulator.gameManager.getState();
  await expect.poll(() => indexOfBytes(readState(), MARK), { interval: 250, timeout: 10_000 }).toBeGreaterThan(0);
};

export const NOISE_BYTES = 256 * 1024;
const PAGE_BYTES = 4096;

/**
 * For a core that packs its states, so that a mark can't be found in one. Noise does not compress. So noise in the
 * console's memory makes each later state larger, also the ones that the resumed game gives.
 * `programAddress` and `unusedAddress` are the console's own addresses of the test program and of memory that nothing
 * uses. The core holds other copies of the program, such as the file that it read, and noise near those breaks it. The
 * console's memory is the one that starts on a page.
 */
export const fillUnusedMemory = (memory, { program, programAddress, unusedAddress }) => {
  const noise = new Uint8Array(NOISE_BYTES);
  for (let at = 0; at < noise.length; at += 65_536) crypto.getRandomValues(noise.subarray(at, at + 65_536));
  const offset = unusedAddress - programAddress;
  let filled = 0;
  let base = 0;
  for (let found = indexOfBytes(memory, program); found >= 0; found = indexOfBytes(memory.subarray(base), program)) {
    const code = base + found;
    const unused = memory.subarray(code + offset, code + offset + NOISE_BYTES);
    if (
      (code - programAddress) % PAGE_BYTES === 0 &&
      unused.length === NOISE_BYTES &&
      unused.every((byte) => byte === 0)
    ) {
      unused.set(noise);
      filled += 1;
    }
    base = code + 1;
  }
  expect(filled).toBeGreaterThan(0);
};
