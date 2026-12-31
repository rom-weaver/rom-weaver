import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, test } from "vitest";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { buildGameBoyRom } from "./emulator-core-fixtures.js";
import { selectFileInputs } from "./patcher-test-shared.js";

const BOOT_TIMEOUT_MS = 45_000;

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
});

const player = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;
const frameCount = () => player()?.EJS_emulator?.gameManager?.getFrameNum?.() ?? 0;
const alertText = () => screen.queryByRole("alert")?.textContent ?? "";

const play = (bytes, fileName) => {
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  selectFileInputs(document.getElementById("emulator-test-file-input"), [new File([bytes], fileName)]);
};

// The NES core refuses a file with no NES header, and EmulatorJS then leaves RetroArch's own menu on screen.
test(
  "a ROM that the core refuses ends in the app's own message",
  async () => {
    play(new Uint8Array(40_976).fill(0x5a), "Not a game.nes");
    await expect.poll(alertText, { timeout: BOOT_TIMEOUT_MS }).toContain("The NES emulator can't read Not a game.nes.");
  },
  BOOT_TIMEOUT_MS + 15_000,
);

test(
  "a game shows its picture once it runs, and a lost picture ends in the app's own message",
  async () => {
    play(buildGameBoyRom(), "Runs.gb");
    await expect.poll(frameCount, { timeout: BOOT_TIMEOUT_MS }).toBeGreaterThan(30);
    expect(document.querySelector(".emulator-status")).toBeNull();
    const canvas = player().document.querySelector("canvas.ejs_canvas");
    canvas.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext();
    await expect.poll(alertText, { timeout: 15_000 }).toContain("The game stopped working");
  },
  BOOT_TIMEOUT_MS + 30_000,
);
