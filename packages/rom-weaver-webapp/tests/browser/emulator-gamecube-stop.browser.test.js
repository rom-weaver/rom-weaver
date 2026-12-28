import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { server } from "vitest/browser";
import { addEntry, disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { showPlayer } from "./emulator-core-controls.js";

beforeEach(showPlayer);

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
});

const currentPlayer = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("Stop on a GameCube game leaves the page running", async () => {
  const base64 = await server.commands.readFile("vendor/test-roms/gxtest.dol", "base64");
  const rom = new File([Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))], "gxtest.dol");
  const checksum = "d".repeat(40);
  addEntry({
    id: "gc",
    blob: rom,
    checksum,
    core: "dolphin",
    fileName: rom.name,
    sizeBytes: rom.size,
    source: "local",
  });
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  await expect.poll(() => currentPlayer()?.__romWeaverGameStarted, { timeout: 90_000 }).toBe(true);
  await pause(5000);
  const player = currentPlayer();
  const emulator = player.EJS_emulator;
  const report = [`canvas ${emulator.frontend.canvas.width}x${emulator.frontend.canvas.height}`];
  const note = (event) => report.push(`error: ${event.message || event.reason}`);
  player.addEventListener("error", note);
  player.addEventListener("unhandledrejection", note);
  const logError = player.console.error.bind(player.console);
  player.console.error = (...args) => {
    report.push(`console: ${args.map(String).join(" ").slice(0, 300)}`);
    logError(...args);
  };
  const started = performance.now();
  try {
    report.push(`state ${emulator.gameManager.getState().byteLength} bytes`);
  } catch (error) {
    report.push(`state failed: ${error}`);
  }
  report.push(`read in ${Math.round(performance.now() - started)} ms`);
  report.push(`heap ${emulator.gameManager.Module.HEAPU8.byteLength}`);
  const pressed = performance.now();
  fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
  await expect.poll(() => document.querySelector(".emulator-stopped"), { timeout: 30_000 }).not.toBeNull();
  report.push(`stopped in ${Math.round(performance.now() - pressed)} ms`);
  report.push(document.querySelector(".emulator-stopped").textContent);
  // TEMPORARY: fail so the runner prints what was measured.
  expect.fail(report.join("\n"));
}, 150_000);
