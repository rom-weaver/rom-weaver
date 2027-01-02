import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import {
  deleteEmulatorSave,
  listEmulatorSaves,
  readEmulatorStopState,
} from "../../src/storage/browser/emulator-saves.ts";
import { resetEmulatorScope, setEmulatorPlayerPreferences } from "../../src/storage/browser/emulator-settings.ts";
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
  vi.restoreAllMocks();
  resetEmulatorScope({ kind: "global" });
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

// Each boot of this game adds one to its count. So only a return to the place shows the count from before.
test("a game whose page was hidden offers its place on the next visit, and goes back to it", async () => {
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  const open = () =>
    selectFileInputs(document.getElementById("emulator-test-file-input"), [
      new File([buildSaveCounterRom()], "Save counter.nes"),
    ]);
  open();
  await expect.poll(countInCore, { timeout: 60_000 }).toBe(1);
  // A game that only just started has no place worth keeping.
  await expect.poll(() => player().EJS_emulator.gameManager.getFrameNum(), { timeout: 60_000 }).toBeGreaterThan(600);
  const isHidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(storedCounts).toEqual([1]);
  const [{ gameId }] = await listEmulatorSaves();
  const place = await readEmulatorStopState(gameId);
  expect(place).toMatchObject({ isAuto: true, isOutdated: false });
  expect(new TextDecoder().decode(place.data.subarray(0, 7))).toBe("RASTATE");

  act(() => {
    for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  });
  isHidden.mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  open();
  await screen.findByRole("heading", { hidden: true, name: "Auto save" }, { timeout: 10_000 });
  fireEvent.click(document.querySelector(".emulator-stopped .btn.primary"));
  await screen.findByText("Back where you stopped", {}, { timeout: 60_000 });
  expect(countInCore()).toBe(1);
}, 180_000);

test("Stop makes an auto save, makes none, or asks, as the settings say", async () => {
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  const button = (name) => screen.findByRole("button", { hidden: true, name }, { timeout: 10_000 });
  const press = async (name) => fireEvent.click(await button(name));
  const isStopped = () => document.querySelector(".emulator-stopped") !== null;
  const readPlace = async () => {
    const [{ gameId }] = await listEmulatorSaves();
    return readEmulatorStopState(gameId);
  };
  // Resume goes back to the place in boot 1. A game that starts over adds one to the count.
  const resume = async () => {
    fireEvent.click(document.querySelector(".emulator-stopped .btn.primary"));
    await expect.poll(() => player()?.__romWeaverCanStop?.(), { timeout: 60_000 }).toBe(true);
    await expect.poll(countInCore).toBe(1);
  };
  const frame = () => player().EJS_emulator.gameManager.getFrameNum();
  // An auto save as the game runs would hide what Stop does.
  act(() => void setEmulatorPlayerPreferences({ autoSave: false }));
  selectFileInputs(document.getElementById("emulator-test-file-input"), [
    new File([buildSaveCounterRom()], "Save counter.nes"),
  ]);
  await expect.poll(countInCore, { timeout: 60_000 }).toBe(1);
  await expect.poll(() => player()?.__romWeaverCanStop?.(), { timeout: 60_000 }).toBe(true);

  // Yes is the default.
  await press("Stop");
  await expect.poll(isStopped, { timeout: 10_000 }).toBe(true);
  const first = await readPlace();
  expect(first).toMatchObject({ isAuto: false });
  await resume();

  act(() => void setEmulatorPlayerPreferences({ stopSave: "no" }));
  await press("Stop");
  await expect.poll(isStopped, { timeout: 10_000 }).toBe(true);
  expect((await readPlace()).savedAt).toBe(first.savedAt);
  expect(await storedCounts()).toEqual([1]);
  await resume();

  act(() => void setEmulatorPlayerPreferences({ stopSave: "ask" }));
  await press("Stop");
  const title = "Auto save before you stop?";
  await screen.findByText(title);
  expect(player().EJS_emulator.paused).toBe(true);
  await press("Cancel");
  const frameBefore = frame();
  await expect.poll(frame, { timeout: 10_000 }).toBeGreaterThan(frameBefore);
  expect(isStopped()).toBe(false);

  await press("Stop");
  await press("Stop without it");
  await expect.poll(isStopped, { timeout: 10_000 }).toBe(true);
  expect((await readPlace()).savedAt).toBe(first.savedAt);
  await resume();

  await press("Stop");
  await press("Auto save and stop");
  await expect.poll(isStopped, { timeout: 10_000 }).toBe(true);
  expect((await readPlace()).savedAt).toBeGreaterThan(first.savedAt);
  await resume();
}, 180_000);
