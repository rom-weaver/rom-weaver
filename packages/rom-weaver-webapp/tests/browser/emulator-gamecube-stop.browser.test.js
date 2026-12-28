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

// A GameCube state is about 150 MB: too large to store, and large enough to crash a phone while it is copied.
test("Stop on a GameCube game takes no save state and leaves the page running", async () => {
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
  expect(currentPlayer().__romWeaverTakeStopState()).toBeNull();
  fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
  await expect.poll(() => document.querySelector(".emulator-stopped"), { timeout: 30_000 }).not.toBeNull();
  expect(document.querySelector(".emulator-stopped").textContent).toContain("Your place was not saved.");
  expect(currentPlayer()).toBeFalsy();
}, 150_000);
