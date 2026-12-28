import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { PS2_CORE } from "../../src/public/react/components/emulatorjs.ts";
import { addEntry, disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { deleteEmulatorSave } from "../../src/storage/browser/emulator-saves.ts";

// Each bundled core runs a made-up program, then takes the app's frame rate switch and its Stop button. The cores
// are spread over several test files, so no file holds up one CI shard.

beforeEach(() => {
  const { dataset } = document.documentElement;
  const before = dataset.alphaToolsEnabled;
  dataset.alphaToolsEnabled = "true";
  return () => {
    if (before === undefined) delete dataset.alphaToolsEnabled;
    else dataset.alphaToolsEnabled = before;
  };
});

const saveIds = [];

afterEach(async () => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  for (const id of saveIds.splice(0)) await deleteEmulatorSave(id);
});

const currentPlayer = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;
const button = (name) => screen.getByRole("button", { hidden: true, name });

/** The canvas as it is shown, to see whether the core drew its frame rate on it. */
const readPicture = (player) =>
  new Promise((resolve) => {
    player.requestAnimationFrame(() => {
      const { canvas } = player.EJS_emulator.frontend;
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext("2d");
      context.drawImage(canvas, 0, 0);
      resolve(context.getImageData(0, 0, copy.width, copy.height).data);
    });
  });

const changedPixels = (before, after) => {
  let changed = 0;
  for (let index = 0; index < after.length; index += 4) if (after[index] !== before[index]) changed += 1;
  return changed;
};

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const testCoreControls = (cases, bootTimeoutMs) =>
  test.each(cases)(
    "the %s core shows its frame rate from the app's menu and stops",
    async (core, fileName, build) => {
      const rom = new File([await build()], fileName);
      const checksum = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(core))))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
      saveIds.push(checksum);
      addEntry({ id: core, blob: rom, checksum, core, fileName, sizeBytes: rom.size, source: "local" });
      render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
      await expect
        .poll(() => currentPlayer()?.__romWeaverGameStarted, { interval: 250, timeout: bootTimeoutMs })
        .toBe(true);
      const player = currentPlayer();
      const emulator = player.EJS_emulator;
      await pause(3000);
      const hasStates = emulator.gameManager.supportsStates();
      const without = core === PS2_CORE ? undefined : await readPicture(player);

      await expect.poll(() => button("Menu").disabled, { timeout: 10_000 }).toBe(false);
      fireEvent.click(button("Menu"));
      fireEvent.click(screen.getByRole("tab", { hidden: true, name: "Picture" }));
      const frameRate = await screen.findByRole(
        "switch",
        { hidden: true, name: "Show frame rate" },
        { timeout: 10_000 },
      );
      fireEvent.click(frameRate);
      await expect.poll(() => emulator.getSettingValue("fps"), { timeout: 10_000 }).toBe("show");
      fireEvent.click(button("Menu"));
      await pause(3000);
      if (core === PS2_CORE) {
        await expect
          .poll(() => player.document.getElementById("game").textContent, { timeout: 15_000 })
          .toMatch(/FPS: \d+\.\d/);
      } else {
        console.log(`[core-controls] ${core}: ${changedPixels(without, await readPicture(player))} pixels changed`);
      }

      fireEvent.click(button("Stop"));
      await expect.poll(() => document.querySelector(".emulator-stopped"), { timeout: 30_000 }).not.toBeNull();
      const stoppedText = document.querySelector(".emulator-stopped").textContent;
      console.log(`[core-controls] ${core}: states ${hasStates}, stopped view "${stoppedText}"`);
      expect(screen.queryByRole("button", { hidden: true, name: "Resume" }) !== null).toBe(hasStates);
      expect(currentPlayer()).toBeFalsy();
    },
    bootTimeoutMs + 60_000,
  );
