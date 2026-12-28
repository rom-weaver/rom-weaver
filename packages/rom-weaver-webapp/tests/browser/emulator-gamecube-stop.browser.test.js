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
/** How far into the console's memory, past the program's own code, a mark goes. The program leaves it alone. */
const MARK_PAST_CODE = 0x00c00000;

/** Where the mark belongs in a state: the program's code shows where the console's memory is in it. */
const markOffset = (state, dol) => {
  const header = new DataView(dol.buffer);
  const code = header.getUint32(0) + Math.floor(header.getUint32(0x90) / 2);
  const at = indexOfBytes(state, dol.subarray(code, code + 64));
  expect(at).toBeGreaterThan(0);
  return at + MARK_PAST_CODE;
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
  const kinds = [];
  window.addEventListener("message", (event) => {
    if (event.data?.source === "rom-weaver-emulator") kinds.push(`${event.data.kind}${event.data.resume ? "+r" : ""}`);
  });
  await resume();
  const frame = currentPlayer();
  const errors = [];
  for (const level of ["error", "warn"]) {
    const print = frame.console[level].bind(frame.console);
    frame.console[level] = (...parts) => {
      errors.push(parts.map((part) => String(part?.stack ?? part?.message ?? part)).join(" ").slice(0, 300));
      print(...parts);
    };
  }
  {
    const header = new DataView(dol.buffer);
    const code = header.getUint32(0) + Math.floor(header.getUint32(0x90) / 2);
    const part = dol.subarray(code, code + 64);
    const swapped = part.map((_, index) => part[index ^ 3]);
    console.log(
      `PROBE code raw=${indexOfBytes(state, part)} swapped=${indexOfBytes(state, swapped)} size=${state.length} packed=${packed.byteLength}`,
    );
  }
  const sent = [];
  frame.addEventListener("message", (event) => {
    sent.push(`${event.data?.kind}:${event.data?.resume ?? ""}:${event.data?.data?.byteLength ?? "-"}`);
  });
  for (let tick = 0; tick < 6; tick++) {
    const manager = frame.EJS_emulator.gameManager;
    console.log(
      `PROBE t${tick} frame=${manager.getFrameNum()} canStop=${frame.__romWeaverCanStop()} file=${manager.FS.analyzePath("/game.state").exists} up=[${kinds.join(",")}] down=[${sent.join(",")}] errors=${JSON.stringify(errors.slice(0, 6))}`,
    );
    await pause(5000);
  }
  await expect.poll(() => currentPlayer()?.__romWeaverCanStop(), { timeout: 30_000 }).toBe(true);

  // Stop again, then put a marked state where Stop stored its own, and come back to the game as after a reload.
  fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
  await expect.poll(stoppedView, { timeout: 60_000 }).not.toBeNull();
  const offset = markOffset(state, dol);
  state.set(MARK, offset);
  unmount();
  await saveEmulatorStopState({
    data: await pipe(state, new CompressionStream("gzip")),
    gameId: gameName,
    gameName,
    label: gameLabel,
  });
  mountPlayer(rom);
  await resume();
  await expect
    .poll(
      async () => {
        const taken = currentPlayer()?.__romWeaverPackStopState();
        if (!taken) return null;
        return Array.from((await unpack(await taken.data)).subarray(offset, offset + MARK.length));
      },
      { interval: 1000, timeout: 90_000 },
    )
    .toEqual(Array.from(MARK));
}, 420_000);
