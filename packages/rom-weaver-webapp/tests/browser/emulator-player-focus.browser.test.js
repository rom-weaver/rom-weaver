import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { expect, onTestFinished, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { addEntry, disposeEntry } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { deleteEmulatorSave } from "../../src/storage/browser/emulator-saves.ts";
import { setEmulatorOption } from "../../src/storage/browser/emulator-settings.ts";
import "../../src/webapp/design-system/index.css";
import "../../src/webapp/design-system/deferred.css";
import { buildMasterSystemPauseRom } from "./emulator-core-fixtures.js";

const CHECKSUM = "5e6b".repeat(10);
const BOOT_TIMEOUT_MS = 45_000;

const frame = () => document.querySelector("#emulator-test-player iframe");
const frameCount = () => frame()?.contentWindow?.EJS_emulator?.gameManager?.getFrameNum?.() ?? 0;
const booted = () => expect.poll(frameCount, { timeout: BOOT_TIMEOUT_MS }).toBeGreaterThan(30);
const barButton = (name) => document.querySelector(`.emulator-bar button[aria-label="${name}"]`);
const found = (name) => expect.poll(() => barButton(name), { timeout: 10_000 }).not.toBeNull();

const startGame = async ({ rewind }) => {
  await page.viewport(1280, 900);
  setEmulatorOption({ kind: "global" }, { name: "rewindEnabled", value: rewind ? "enabled" : "disabled" });
  onTestFinished(async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    cleanup();
    disposeEntry("segaMS-focus");
    localStorage.clear();
    await deleteEmulatorSave(CHECKSUM);
  });
  const blob = new Blob([buildMasterSystemPauseRom()]);
  addEntry({
    blob,
    checksum: CHECKSUM,
    core: "segaMS",
    fileName: "focus.sms",
    id: "segaMS-focus",
    sizeBytes: blob.size,
    source: "local",
  });
  const view = createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView));
  render(createElement("div", { className: "rw-app" }, view));
  await booted();
};

test(
  "tabbing off Rewind keeps the keyboard on the player bar",
  async () => {
    await startGame({ rewind: true });
    await found("Rewind (hold)");
    const rewind = barButton("Rewind (hold)");
    const buttons = [...document.querySelectorAll(".emulator-bar button:not(:disabled)")].filter(
      (button) => button.offsetParent,
    );
    const at = buttons.indexOf(rewind);
    rewind.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(buttons[at + 1]);
    rewind.focus();
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(buttons[at - 1]);
  },
  BOOT_TIMEOUT_MS + 30_000,
);

test(
  "a click on the disc button hands the keyboard back to the game",
  async () => {
    await startGame({ rewind: false });
    await found("Fast forward");
    // The bundled test programs have one disc, so the page is told that this game has two.
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          gameId: CHECKSUM,
          kind: "player-state",
          source: "rom-weaver-emulator",
          state: { canChangeSpeed: true, canSaveState: true, disc: 0, discCount: 2, volume: 0.5 },
        },
        source: frame().contentWindow,
      }),
    );
    await found("Disc 1 of 2, switch disc");
    await userEvent.click(barButton("Disc 1 of 2, switch disc"));
    await expect.poll(() => document.activeElement).toBe(frame());
    await expect
      .poll(() => frame().contentDocument.activeElement)
      .toBe(frame().contentWindow.EJS_emulator.frontend.elements.parent);
  },
  BOOT_TIMEOUT_MS + 30_000,
);

test(
  "restarting the player to apply rewind keeps fullscreen",
  async () => {
    await startGame({ rewind: false });
    await found("Fullscreen");
    await userEvent.click(barButton("Fullscreen"));
    await expect.poll(() => document.fullscreenElement?.className ?? "").toContain("emulator-player-shell");
    const shell = document.fullscreenElement;
    const player = frame();
    setEmulatorOption({ kind: "global" }, { name: "rewindEnabled", value: "enabled" });
    await userEvent.click(barButton("Menu"));
    await userEvent.click(page.getByRole("button", { name: "Restart to apply" }));
    await expect.poll(() => frame() !== null && frame() !== player, { timeout: 10_000 }).toBe(true);
    await booted();
    await found("Rewind (hold)");
    expect(document.fullscreenElement).toBe(shell);
    expect(barButton("Exit fullscreen")).not.toBeNull();
  },
  2 * BOOT_TIMEOUT_MS + 30_000,
);
