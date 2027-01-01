import { render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { addEntry } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { deleteEmulatorSave, readEmulatorStopState } from "../../src/storage/browser/emulator-saves.ts";
import { build3dsxTestProgram, N3DSX_DATA_BYTES, N3DSX_PROGRAM_START } from "./emulator-3ds-fixture.js";
import { closeGame, pause, showPlayer } from "./emulator-core-controls.js";
import { DRAWN_SHARE, expectPicture } from "./emulator-picture.js";
import { fillUnusedMemory, NOISE_BYTES, reachPlace, resumeGame, stopGame } from "./emulator-stop-place.js";

beforeEach(showPlayer);

const CHECKSUM = "c".repeat(40);
const BOOT_TIMEOUT_MS = 90_000;
afterEach(async () => {
  closeGame();
  await deleteEmulatorSave(CHECKSUM);
});

/** The test program and a function that opens it in the player. */
const testGame = () => {
  const program = build3dsxTestProgram();
  const rom = new File([program], "loop.3dsx");
  const openGame = () => {
    addEntry({
      id: "3ds",
      blob: rom,
      checksum: CHECKSUM,
      core: "3ds",
      fileName: rom.name,
      sizeBytes: rom.size,
      source: "local",
    });
    render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  };
  return { program, openGame };
};

const fillMemory = (gameManager, program) =>
  fillUnusedMemory(gameManager.Module.HEAPU8, {
    program: program.subarray(N3DSX_PROGRAM_START, -N3DSX_DATA_BYTES),
    programAddress: 0x100000,
    unusedAddress: 0x900000,
  });

test(
  "Stop on a 3DS game keeps its place, and Resume returns to it",
  async () => {
    const { program, openGame } = testGame();
    openGame();
    const { gameManager } = (await reachPlace(BOOT_TIMEOUT_MS)).EJS_emulator;
    await pause(3000);
    const heapSize = gameManager.Module.HEAPU8.length;
    const emptySize = gameManager.getState().byteLength;
    // The console has about 300 MB of memory. A copy of it on the way would crash a phone's tab.
    expect(gameManager.Module.HEAPU8.length).toBe(heapSize);
    fillMemory(gameManager, program);

    await stopGame();
    expect((await readEmulatorStopState(CHECKSUM)).data.length).toBeGreaterThan(emptySize + NOISE_BYTES / 2);

    // As after a reload.
    closeGame();
    openGame();
    const resumed = (await resumeGame(BOOT_TIMEOUT_MS)).EJS_emulator;
    await expect
      .poll(() => resumed.gameManager.getState().byteLength, { interval: 1000, timeout: 20_000 })
      .toBeGreaterThan(emptySize + NOISE_BYTES / 2);
    expect(resumed.gameManager.Module.HEAPU8.length).toBe(heapSize);
    await expectPicture(resumed, { share: DRAWN_SHARE });
  },
  BOOT_TIMEOUT_MS * 3,
);

test(
  "holding rewind in a 3DS game keeps the game where it is",
  async () => {
    const { program, openGame } = testGame();
    openGame();
    const first = (await reachPlace(BOOT_TIMEOUT_MS)).EJS_emulator;
    // The core reads this setting at launch.
    first.frontend.changeSettingOption("rewindEnabled", "enabled");
    first.saveSettings();
    await pause(2000);
    closeGame();
    openGame();
    const { gameManager, rewindEnabled } = (await reachPlace(BOOT_TIMEOUT_MS)).EJS_emulator;
    expect(rewindEnabled).toBe(true);
    await pause(3000);
    const emptySize = gameManager.getState().byteLength;
    fillMemory(gameManager, program);
    gameManager.simulateInput(0, 28, 1);
    await pause(1500);
    gameManager.simulateInput(0, 28, 0);
    await pause(1000);
    expect(gameManager.getState().byteLength).toBeGreaterThan(emptySize + NOISE_BYTES / 2);
  },
  BOOT_TIMEOUT_MS * 3,
);
