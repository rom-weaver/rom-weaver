import { render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PS2_CORE } from "../../src/public/react/components/emulatorjs.ts";
import { addEntry } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { deleteEmulatorSave, readEmulatorStopState } from "../../src/storage/browser/emulator-saves.ts";
import teapotUrl from "../fixtures/ps2/teapot.chd?url";
import { showPlayer } from "./emulator-core-controls.js";
import {
  closeGame,
  currentPlayer,
  fillUnusedMemory,
  indexOfBytes,
  NOISE_BYTES,
  reachPlace,
  resumeGame,
  stopGame,
} from "./emulator-stop-place.js";

beforeEach(showPlayer);

const CHECKSUM = "e".repeat(40);
const BOOT_TIMEOUT_MS = 90_000;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(async () => {
  vi.restoreAllMocks();
  closeGame();
  await deleteEmulatorSave(CHECKSUM);
});

const openGame = (rom) => {
  addEntry({
    id: "ps2",
    blob: rom,
    checksum: CHECKSUM,
    core: PS2_CORE,
    fileName: rom.name,
    sizeBytes: rom.size,
    source: "local",
  });
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
};

/** The core takes a few seconds to start, and only then loads the place. */
const reachRunningPlace = async () => {
  await expect.poll(() => currentPlayer()?.__romWeaverOwnStates?.isRunning(), { timeout: BOOT_TIMEOUT_MS }).toBe(true);
  return reachPlace(BOOT_TIMEOUT_MS);
};

/** The size of the console's packed main memory in a PCSX2 state. The state is a ZIP, with its list of files at the end. */
const packedMemorySize = (state) => {
  const name = new TextEncoder().encode("eeMemory.bin");
  const first = indexOfBytes(state, name);
  const at = first + 1 + indexOfBytes(state.subarray(first + 1), name);
  const HEADER_BYTES = 46;
  return new DataView(state.buffer, state.byteOffset + at - HEADER_BYTES).getUint32(20, true);
};

/** Code of the test program at 0x00100020 in the console's memory. */
const PROGRAM = new Uint8Array([
  0xbc, 0x29, 0xe1, 0x4b, 0xbd, 0x30, 0xe1, 0x4b, 0xbe, 0x38, 0xe1, 0x4b, 0x4b, 0x40, 0xe1, 0x4b, 0xbc, 0x29, 0xe2,
  0x4b, 0xbd, 0x30, 0xe2, 0x4b, 0xbe, 0x38, 0xe2, 0x4b, 0x8b, 0x40, 0xe2, 0x4b,
]);

test(
  "Stop on a PS2 game keeps its place, and Resume returns to it",
  async () => {
    const rom = new File([await (await fetch(teapotUrl)).blob()], "teapot.chd");
    openGame(rom);
    const player = await reachRunningPlace();
    await pause(5000);
    const emptySize = packedMemorySize(await player.__romWeaverOwnStates.take());
    fillUnusedMemory(player.EJS_emulator.gameManager.Module.HEAPU8, {
      program: PROGRAM,
      programAddress: 0x100020,
      unusedAddress: 0x1000020,
    });

    await stopGame();
    const stored = await readEmulatorStopState(CHECKSUM);
    expect(packedMemorySize(stored.data)).toBeGreaterThan(emptySize + NOISE_BYTES / 2);

    // As after a reload.
    closeGame();
    openGame(rom);
    await resumeGame(BOOT_TIMEOUT_MS);
    const resumed = await reachRunningPlace();
    expect(packedMemorySize(await resumed.__romWeaverOwnStates.take())).toBeGreaterThan(emptySize + NOISE_BYTES / 2);
    // The states' file does not stay in the page's memory.
    expect(resumed.EJS_emulator.gameManager.Module.FS.readdir("/states")).toEqual([".", ".."]);
  },
  BOOT_TIMEOUT_MS * 3,
);

test(
  "a PS2 game whose page was hidden keeps its place",
  async () => {
    openGame(new File([await (await fetch(teapotUrl)).blob()], "teapot.chd"));
    const player = await reachRunningPlace();
    // A game that only just started has no place worth keeping.
    await expect
      .poll(() => player.EJS_emulator.gameManager.getFrameNum(), { timeout: BOOT_TIMEOUT_MS })
      .toBeGreaterThan(600);
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => readEmulatorStopState(CHECKSUM), { timeout: 30_000 }).toMatchObject({ isAuto: true });
    const { data } = await readEmulatorStopState(CHECKSUM);
    expect(packedMemorySize(data)).toBeGreaterThan(0);
  },
  BOOT_TIMEOUT_MS * 2,
);

/** The console's memory card says that the game still writes to it, for as long as the test wants. */
const holdCardBusy = ({ Module }) => {
  const original = Module._pcsx2web_memcard_status;
  // The status is a pointer to a number whose lowest bit says so. This byte of the program is odd and never changes.
  const busyAt = indexOfBytes(Module.HEAPU8, PROGRAM) + 2;
  Module._pcsx2web_memcard_status = () => busyAt;
  return () => {
    Module._pcsx2web_memcard_status = original;
  };
};

test(
  "Stop right after a PS2 in-game save looks paused until the memory card is written",
  async () => {
    const rom = new File([await (await fetch(teapotUrl)).blob()], "teapot.chd");
    openGame(rom);
    const { gameManager } = (await reachRunningPlace()).EJS_emulator;
    await pause(5000);
    const volume = gameManager.Module.AL.currentCtx.sources[0].gain.gain;
    const freeCard = holdCardBusy(gameManager);

    const stopped = stopGame();
    await expect.poll(() => document.querySelector(".emulator-saving > img"), { timeout: 10_000 }).not.toBeNull();
    expect(document.querySelector(".emulator-saving").textContent).toContain("Saving your place");
    expect(volume.value).toBe(0);
    const frame = gameManager.getFrameNum();
    await expect.poll(() => gameManager.getFrameNum(), { timeout: 10_000 }).toBeGreaterThan(frame + 10);

    freeCard();
    await stopped;
    expect(document.querySelector(".emulator-saving")).toBeNull();
    expect((await readEmulatorStopState(CHECKSUM)).data.length).toBeGreaterThan(0);
  },
  BOOT_TIMEOUT_MS * 2,
);
