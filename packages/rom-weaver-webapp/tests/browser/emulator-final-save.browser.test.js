import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, test } from "vitest";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { deleteEmulatorSave, listEmulatorSaves } from "../../src/storage/browser/emulator-saves.ts";
import { selectFileInputs } from "./patcher-test-shared.js";

// The vendored EmulatorJS files MUST be present.

const SAVE_MARK = 0xa5;

/** An NES cartridge with a battery. Each boot adds one to the count at $6001, behind a mark at $6000. */
const buildSaveCounterRom = () => {
  const header = [0x4e, 0x45, 0x53, 0x1a, 1, 1, 0x12, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const program = [
    [0x78, 0xd8, 0xa2, 0xff, 0x9a, 0xe8], // SEI; CLD; LDX #$FF; TXS; INX
    [0x8e, 0x00, 0x20, 0x8e, 0x01, 0x20, 0x8e, 0x10, 0x40], // Turn off interrupts and the picture.
    [0xad, 0x00, 0x60, 0xc9, SAVE_MARK, 0xf0, 0x08], // Keep the count when the mark is there.
    [0xa9, SAVE_MARK, 0x8d, 0x00, 0x60, 0x8e, 0x01, 0x60], // Write the mark and a count of zero.
    [0xee, 0x01, 0x60, 0x4c, 0x21, 0xc0], // INC $6001; loop forever.
  ].flat();
  const rom = new Uint8Array(header.length + 0x4000 + 0x2000);
  rom.set(header);
  rom.set(program, header.length);
  rom.set([0x21, 0xc0, 0x00, 0xc0, 0x21, 0xc0], header.length + 0x3ffa);
  return rom;
};

const player = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;

/** The count in the running core. It skips EmulatorJS's save event, so it never stores a save itself. */
const countInCore = () => {
  const { gameManager } = player()?.EJS_emulator ?? {};
  if (!(gameManager && player().__romWeaverGameStarted)) return undefined;
  gameManager.functions.saveSaveFiles();
  const path = gameManager.getSaveFilePath();
  if (!gameManager.FS.analyzePath(path).exists) return undefined;
  const memory = gameManager.FS.readFile(path);
  return memory[0] === SAVE_MARK ? memory[1] : undefined;
};
const storedCounts = async () => (await listEmulatorSaves()).map(({ sram }) => sram?.[1]);

afterEach(async () => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  for (const { gameId } of await listEmulatorSaves()) await deleteEmulatorSave(gameId);
});

test("Stop stores the save of a running game, and the next play continues from it", async () => {
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  const play = async (count) => {
    selectFileInputs(document.getElementById("emulator-test-file-input"), [
      new File([buildSaveCounterRom()], "Save counter.nes"),
    ]);
    // A ROM that was stopped before opens stopped, with its stored place.
    if (count > 1)
      fireEvent.click(await screen.findByRole("button", { hidden: true, name: "Start from the beginning" }));
    await expect.poll(countInCore, { timeout: 60_000 }).toBe(count);
    // The player asks for its stored save as it starts. Stop MUST NOT come before that answer.
    await new Promise((resolve) => globalThis.setTimeout(resolve, 1000));
    expect(countInCore()).toBe(count);
  };
  const stop = () => fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));

  await play(1);
  expect(await storedCounts()).toEqual([]);
  stop();
  await screen.findByRole("button", { hidden: true, name: "Start from the beginning" }, { timeout: 10_000 });
  await expect.poll(storedCounts).toEqual([1]);

  // The stopped game is closed, so the next play opens the ROM anew.
  act(() => {
    for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  });
  // The core boots before it gets the save, then restarts with it.
  await play(2);
  stop();
  await expect.poll(storedCounts).toEqual([2]);
}, 180_000);
