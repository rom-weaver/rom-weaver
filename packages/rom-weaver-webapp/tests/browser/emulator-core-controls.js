import { fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { PS2_CORE } from "../../src/public/react/components/emulatorjs.ts";
import { addEntry } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { deleteEmulatorSave } from "../../src/storage/browser/emulator-saves.ts";
import { expectPicture } from "./emulator-picture.js";
import { closeGame, currentPlayer, expectResumeReturnsToPlace, stopGame } from "./emulator-stop-place.js";

// Each bundled core runs a made-up program and shows its picture, then takes the app's frame rate switch and its Stop button. The cores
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
  closeGame();
  for (const id of saveIds.splice(0)) await deleteEmulatorSave(id);
});

const button = (name) => screen.getByRole("button", { hidden: true, name });

const COMPRESSED_STATES = new Set(["3ds", "dolphin", PS2_CORE]);

export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Each case is a core, a file name, its builder and the least share of the picture in a second colour. */
export const testCoreControls = (cases, bootTimeoutMs) =>
  test.each(cases)(
    "the %s core shows a picture and its frame rate from the app's menu, and stops",
    async (core, fileName, build, share) => {
      const rom = new File([await build()], fileName);
      const checksum = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(core))))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
      saveIds.push(checksum);
      const openGame = () => {
        addEntry({ id: core, blob: rom, checksum, core, fileName, sizeBytes: rom.size, source: "local" });
        render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
      };
      openGame();
      await expect
        .poll(() => currentPlayer()?.__romWeaverGameStarted, { interval: 250, timeout: bootTimeoutMs })
        .toBe(true);
      const player = currentPlayer();
      const emulator = player.EJS_emulator;
      await pause(3000);
      const hasStates = emulator.gameManager.supportsStates();
      expect(emulator.frontend.canvas.width).toBeGreaterThan(0);
      await expectPicture(emulator, { share });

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

      // Reading a state MUST leave nothing behind in the core. The core hands out the same address again once the
      // last state is freed. It gives a new address each time while states pile up.
      if (hasStates && !COMPRESSED_STATES.has(core)) {
        const { Module: module } = emulator.gameManager;
        const addresses = [1, 2, 3, 4, 5].map(() => {
          emulator.gameManager.getState();
          const address = Number(module.UTF8ToString(module._save_state_info()).split("|")[1]);
          module._free(address);
          return address;
        });
        expect.soft(new Set(addresses).size, addresses.join(" / ")).toBeLessThan(addresses.length);
      }

      const view = await stopGame();
      expect(within(view).queryByRole("button", { hidden: true, name: "Resume" }), view.textContent).not.toBeNull();
      expect(currentPlayer()).toBeFalsy();

      // Each of these compresses its state, and has a test of its own.
      if (COMPRESSED_STATES.has(core)) return;
      const reopen = () => {
        closeGame();
        openGame();
      };
      await expectResumeReturnsToPlace(checksum, { reopen, timeout: bootTimeoutMs });
    },
    bootTimeoutMs * 2 + 75_000,
  );
