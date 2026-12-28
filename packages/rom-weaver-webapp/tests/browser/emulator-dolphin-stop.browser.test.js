import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, test } from "vitest";
import { server } from "vitest/browser";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { selectFileInputs } from "./patcher-test-shared.js";

// Temporary check: does Stop break on a running GameCube game, before or after the page was hidden?
// The DOL is not committed. `node scripts/ensure-gamecube-test-dol.mjs` downloads the pinned,
// hash-checked copy into the ignored vendor/test-roms/ inside the checkout, where Vite may read it.
const DOL_PATH = "vendor/test-roms/gxtest.dol";
const FETCH_COMMAND = "node scripts/ensure-gamecube-test-dol.mjs (run from packages/rom-weaver-webapp)";
const CASE_TIMEOUT_MS = 180_000;

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
});

const readDol = async () => {
  const base64 = await server.commands.readFile(DOL_PATH, "base64").catch((error) => {
    throw new Error(`The GameCube test DOL is missing at ${DOL_PATH}. Fetch it with: ${FETCH_COMMAND}`, {
      cause: error,
    });
  });
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
};

const mountTestView = () =>
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));


const currentPlayer = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const setHidden = (hidden) => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event("visibilitychange"));
};

test.each([
  ["stays on screen", false],
  ["was hidden and came back", true],
])(
  "Stop ends a running GameCube game that %s",
  async (_label, leaves) => {
    const errors = [];
    const onError = (event) => errors.push(String(event.message ?? event.reason));
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onError);
    mountTestView();
    selectFileInputs(document.getElementById("emulator-test-file-input"), [new File([await readDol()], "gxtest.dol")]);
    await expect.poll(() => currentPlayer()?.__romWeaverGameStarted, { timeout: 150_000 }).toBe(true);
    await wait(3000);
    if (leaves) {
      setHidden(true);
      await wait(2000);
      setHidden(false);
      delete document.hidden;
      await wait(2000);
    }
    const contexts = [...(currentPlayer().__romWeaverAudioContexts ?? [])].map((context) => context.state);
    console.log(`[gamecube-stop] audio contexts before Stop: ${contexts.join(",")}`);
    fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));
    await expect.poll(() => document.querySelector(".emulator-stopped"), { timeout: 60_000 }).not.toBeNull();
    await wait(3000);
    console.log(`[gamecube-stop] stopped view: ${document.querySelector(".emulator-stopped").textContent}`);
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onError);
    expect(errors).toEqual([]);
  },
  CASE_TIMEOUT_MS + 60_000,
);
