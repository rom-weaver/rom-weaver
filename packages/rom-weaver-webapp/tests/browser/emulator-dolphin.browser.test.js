import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, onTestFinished, test } from "vitest";
import { server } from "vitest/browser";
import { runEmulatorBootCheck } from "../../src/public/react/components/emulator-boot-check.ts";
import { PAD_PREFERENCES_KEY } from "../../src/public/react/emulator-pad-preferences.ts";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { selectFileInputs } from "./patcher-test-shared.js";

// Boots a GameCube homebrew DOL (GPL-2.0 gxtest) through the Test page and the headless boot check.
// The DOL is not committed. `node scripts/ensure-gamecube-test-dol.mjs` downloads the pinned,
// hash-checked copy into the ignored vendor/test-roms/ inside the checkout, where Vite may read it.
const DOL_PATH = "vendor/test-roms/gxtest.dol";
const FETCH_COMMAND = "node scripts/ensure-gamecube-test-dol.mjs (run from packages/rom-weaver-webapp)";
const RVZ_FIXTURE_URL = "/tests/fixtures/browser-generated/game.rvz";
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

test(
  "Test boots a GameCube DOL in the dolphin core and leaves no page error",
  async () => {
    expect(crossOriginIsolated).toBe(true);
    const errors = [];
    const onError = (event) => errors.push(event.message);
    window.addEventListener("error", onError);
    // The core prints its speed line from a worker thread. The player repeats it on this page's
    // console, which the app log records.
    const perfLines = [];
    const nativeDebug = console.debug;
    console.debug = (...args) => {
      if (typeof args[0] === "string" && args[0].startsWith("[dolphin-perf]")) perfLines.push(args[0]);
      nativeDebug.apply(console, args);
    };
    onTestFinished(() => {
      console.debug = nativeDebug;
    });
    // The pad shows by itself only on a touch screen.
    localStorage.setItem(PAD_PREFERENCES_KEY, JSON.stringify({ mode: "on" }));
    onTestFinished(() => localStorage.removeItem(PAD_PREFERENCES_KEY));
    mountTestView();
    selectFileInputs(document.getElementById("emulator-test-file-input"), [new File([await readDol()], "gxtest.dol")]);

    await expect.poll(() => currentPlayer()?.__romWeaverGameStarted, { timeout: 150_000 }).toBe(true);
    window.removeEventListener("error", onError);
    const player = currentPlayer();
    expect(screen.queryByRole("alert")?.textContent).toBeUndefined();
    expect(player.EJS_core).toBe("dolphin");
    expect(Object.keys(player.EJS_externalFiles)).toEqual(["/home/web_user/retroarch/system/"]);
    expect(player.EJS_cacheConfig.enabled).toBe(false);
    expect(player.EJS_dolphinBootFailure).toBeUndefined();
    expect(player.EJS_emulator.gameManager.FS.readdir("/home/web_user/retroarch/system/")).toContain("dolphin-emu");
    expect(errors).toEqual([]);
    const controlNames = [...player.EJS_emulator.frontend.controlMenu.querySelectorAll("[data-label]")].map((row) =>
      row.getAttribute("data-label"),
    );
    expect(controlNames).toEqual(expect.arrayContaining(["Z", "L", "R", "STICK UP", "C-STICK UP"]));
    expect(controlNames).not.toContain("L2");
    const { controlMenu, controlPopup } = player.EJS_emulator.frontend;
    controlMenu.querySelector('[data-id="12"]').dispatchEvent(new player.MouseEvent("mousedown", { bubbles: true }));
    expect(controlPopup.textContent).toContain("[ L ]");
    controlPopup.parentElement.parentElement.setAttribute("hidden", "");
    const padButtons = () =>
      [...document.querySelectorAll(".emulator-pad-host button")].map((button) => button.getAttribute("aria-label"));
    await expect.poll(padButtons).toEqual(expect.arrayContaining(["A", "B", "X", "Y", "L", "R", "Z", "Start"]));
    // EmulatorJS parks its hidden menu bar below the player; the player must not scroll to it, or the
    // top of the picture moves off screen. This page has none of the app styles that show the player's
    // dialog inline and size its frame, so the test does both.
    player.frameElement.closest("dialog").style.display = "block";
    player.frameElement.style.cssText = "display:block;width:640px;height:360px";
    const game = player.document.getElementById("game");
    const overflow = player.document.createElement("div");
    overflow.style.height = "600px";
    game.append(overflow);
    game.scrollTop = game.scrollHeight;
    expect(game.clientHeight).toBe(360);
    expect(game.scrollTop).toBe(0);
    overflow.remove();

    await expect.poll(() => perfLines.length, { timeout: 20_000 }).toBeGreaterThan(0);
    expect(perfLines[0]).toMatch(/^\[dolphin-perf\] game speed \d+%/);

    const { gameManager } = player.EJS_emulator;
    const state = gameManager.getState();
    expect(state.byteLength).toBeGreaterThan(1024 * 1024);
    gameManager.loadState(state);
    const framesAtLoad = gameManager.getFrameNum();
    await expect.poll(() => gameManager.getFrameNum(), { timeout: 20_000 }).toBeGreaterThan(framesAtLoad + 30);
    expect(errors).toEqual([]);
  },
  CASE_TIMEOUT_MS,
);

/** A one-block `.gcs`, the file a GameShark writes: its header, the card's directory entry, and the save. */
const createGameSharkSave = () => {
  const entry = new Uint8Array(0x40);
  entry.set(new TextEncoder().encode("GXTE01"));
  entry[6] = 0xff;
  entry.set(new TextEncoder().encode("browser-test"), 8);
  entry.set([0, 1, 0xff, 0xff], 0x38);
  const save = new Uint8Array(0x150 + 0x2000).fill(7, 0x150);
  save.set(new TextEncoder().encode("GCSAVE"));
  save.set(entry, 0x110);
  return save;
};

test(
  "Test converts a dropped GameCube save and has it on the core's card before the game starts",
  async () => {
    mountTestView();
    const files = [new File([await readDol()], "gxtest.dol"), new File([createGameSharkSave()], "save.gcs")];
    selectFileInputs(document.getElementById("emulator-test-file-input"), files);

    await expect.poll(() => currentPlayer()?.__romWeaverGameStarted, { timeout: 150_000 }).toBe(true);
    const { FS } = currentPlayer().EJS_emulator.gameManager;
    // The core makes its own folders beside the card when it starts, which shows that this is the folder it reads.
    const coreFolders = FS.readdir("/data/saves/dolphin-emu/User");
    expect(coreFolders).toEqual(expect.arrayContaining(["Config", "GC"]));
    expect(FS.analyzePath("/data/saves/User").exists).toBe(false);
    const card = "/data/saves/dolphin-emu/User/GC/USA/Card A";
    expect(FS.readdir(card)).toContain("01-GXTE-browser-test.gci");
    const save = FS.readFile(`${card}/01-GXTE-browser-test.gci`);
    expect(save.length).toBe(0x2040);
    expect(save[0x40]).toBe(7);
    expect(screen.queryByRole("alert")?.textContent).toBeUndefined();
    expect(await screen.findByText(/^Save loaded/)).toBeTruthy();
    FS.unlink(`${card}/01-GXTE-browser-test.gci`);
  },
  CASE_TIMEOUT_MS,
);

test(
  "the headless boot check boots a GameCube DOL",
  async () => {
    const outcome = await runEmulatorBootCheck({
      checksum: "a".repeat(40),
      core: "dolphin",
      dataUrl: new URL("/emulatorjs/data/", document.baseURI).href,
      fileName: "gxtest.dol",
      rom: new Blob([await readDol()]),
      systemZipUrl: new URL("/emulatorjs/data/dolphin/dolphin-sys.zip", document.baseURI).href,
      timeoutMs: 120_000,
    });
    expect(outcome.status).toBe("boots");
  },
  CASE_TIMEOUT_MS,
);

test("Test keeps a GameCube RVZ compressed and hands it to the dolphin core", async () => {
  const rvz = new Uint8Array(await (await fetch(RVZ_FIXTURE_URL)).arrayBuffer());
  mountTestView();
  selectFileInputs(document.getElementById("emulator-test-file-input"), [new File([rvz], "game.rvz")]);

  await expect.poll(() => getEmulatorSessionState().entries[0]?.core).toBe("dolphin");
  const [entry] = getEmulatorSessionState().entries;
  expect(entry.fileName).toBe("game.rvz");
  expect(entry.blob.size).toBe(rvz.length);
});
