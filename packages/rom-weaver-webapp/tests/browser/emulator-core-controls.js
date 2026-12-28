import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { PS2_CORE } from "../../src/public/react/components/emulatorjs.ts";
import { addEntry, disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { deleteEmulatorSave } from "../../src/storage/browser/emulator-saves.ts";

// Each bundled core runs a made-up program, then takes the app's frame rate switch and its Stop button. The cores
// are spread over several test files, so no file holds up one CI shard.

/** Without the app's CSS the player's dialog is hidden, which would leave the core a canvas with no size. */
export const showPlayer = () => {
  const style = document.createElement("style");
  style.textContent =
    "dialog.emulator-fullscreen-dialog{display:block!important;position:static!important}" +
    ".emulator-player-frame{width:640px;height:480px}.emulator-player-frame iframe{width:100%;height:100%}";
  document.head.append(style);
  return () => style.remove();
};

beforeEach(showPlayer);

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
      expect(emulator.frontend.canvas.width).toBeGreaterThan(0);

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
      }

      // Stop, Save and Restart all read a state this way, so a core that has them MUST give one each time.
      // A dolphin state is too large to read three times over.
      if (hasStates && core !== "dolphin") {
        const reads = [1, 2, 3].map(() => {
          try {
            return `${emulator.gameManager.getState().byteLength} bytes`;
          } catch (error) {
            const raw = emulator.gameManager.Module.cwrap("save_state_info", "string", [])();
            return `threw "${String(error.message).slice(0, 60)}", info "${raw.slice(0, 60)}"`;
          }
        });
        expect
          .soft(
            reads.filter((read) => read.startsWith("threw")),
            reads.join(" / "),
          )
          .toEqual([]);
      }

      // Temporary: says whether a core that gives no state is running frames at all, and whether it gives one later.
      if (hasStates && core !== "dolphin") {
        const read = () => {
          try {
            return `${emulator.gameManager.getState().byteLength} bytes`;
          } catch {
            return "no state";
          }
        };
        if (read() === "no state") {
          const first = emulator.gameManager.getFrameNum();
          await pause(2000);
          const second = emulator.gameManager.getFrameNum();
          await pause(12_000);
          const module = emulator.gameManager.Module;
          const ram = module.UTF8ToString(module._get_memory_data(module.stringToNewUTF8("RETRO_MEMORY_SYSTEM_RAM")));
          const report = `PROBE ${core}: frames ${first} then ${second}, ram "${ram.slice(0, 40)}", later ${read()}`;
          expect.soft(false, report).toBe(true);
        }
      }

      fireEvent.click(button("Stop"));
      await expect.poll(() => document.querySelector(".emulator-stopped"), { timeout: 30_000 }).not.toBeNull();
      // The bar has a Resume button of its own, so look in the stopped view. A GameCube place is too large to keep.
      const view = document.querySelector(".emulator-stopped");
      const offersResume = within(view).queryByRole("button", { hidden: true, name: "Resume" }) !== null;
      expect(offersResume, view.textContent).toBe(hasStates && core !== "dolphin");
      expect(currentPlayer()).toBeFalsy();
    },
    bootTimeoutMs + 45_000,
  );
