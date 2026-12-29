import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { expect, onTestFinished, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { PAD_PREFERENCES_KEY } from "../../src/public/react/emulator-pad-preferences.ts";
import { addEntry, disposeEntry } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { deleteEmulatorSave } from "../../src/storage/browser/emulator-saves.ts";
import "../../src/webapp/design-system/index.css";
import "../../src/webapp/design-system/deferred.css";
import { buildMasterSystemPauseRom, PAUSE_MARKER } from "./emulator-core-fixtures.js";

const CHECKSUM = "5e6a".repeat(10);
const BOOT_TIMEOUT_MS = 45_000;

const gameManager = () =>
  document.querySelector("#emulator-test-player iframe")?.contentWindow?.EJS_emulator?.gameManager;

/** Whether the console's memory holds the marker that the test program writes when Pause is pressed. */
const sawPause = () => new TextDecoder("latin1").decode(gameManager().getState()).includes(PAUSE_MARKER);

const pauseButton = () => document.querySelector('.emulator-pad-host button[aria-label="Pause"]');

const PRESSES = {
  "the pad's button": () => userEvent.click(pauseButton(), { delay: 300 }),
  "the key shown under it": async () => {
    await expect.poll(() => pauseButton().textContent, { timeout: 10_000 }).toBe("PauseV");
    const { document: frame, KeyboardEvent } = document.querySelector("#emulator-test-player iframe").contentWindow;
    const send = (type) =>
      frame.activeElement.dispatchEvent(
        new KeyboardEvent(type, { bubbles: true, code: "KeyV", key: "v", keyCode: 86 }),
      );
    send("keydown");
    await new Promise((resolve) => setTimeout(resolve, 300));
    send("keyup");
  },
};

test.each(Object.keys(PRESSES))(
  "%s pauses the Master System",
  async (press) => {
    await page.viewport(1280, 900);
    localStorage.setItem(PAD_PREFERENCES_KEY, JSON.stringify({ mode: "on" }));
    onTestFinished(async () => {
      cleanup();
      disposeEntry("segaMS-pause");
      localStorage.removeItem(PAD_PREFERENCES_KEY);
      await deleteEmulatorSave(CHECKSUM);
    });
    const blob = new Blob([buildMasterSystemPauseRom()]);
    addEntry({
      blob,
      checksum: CHECKSUM,
      core: "segaMS",
      fileName: "pause.sms",
      id: "segaMS-pause",
      sizeBytes: blob.size,
      source: "local",
    });
    // The pad finds the pressed button by its place, which the app's styles set inside `.rw-app`.
    const view = createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView));
    render(createElement("div", { className: "rw-app" }, view));
    await expect.poll(() => gameManager()?.getFrameNum?.() ?? 0, { timeout: BOOT_TIMEOUT_MS }).toBeGreaterThan(30);
    expect(sawPause()).toBe(false);

    await expect.poll(pauseButton, { timeout: 10_000 }).not.toBeNull();
    await PRESSES[press]();

    await expect.poll(sawPause, { timeout: 10_000 }).toBe(true);
  },
  BOOT_TIMEOUT_MS + 45_000,
);
