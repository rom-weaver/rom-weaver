import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, onTestFinished, test } from "vitest";
import { server } from "vitest/browser";
import { getIngestOutputBlob } from "../../src/platform/browser/browser-api.ts";
import { browserRuntime } from "../../src/platform/browser/workflow-runtime.ts";
import { createEmulatorGameIdentity } from "../../src/public/react/components/emulator-document.ts";
import { PAD_PREFERENCES_KEY } from "../../src/public/react/emulator-pad-preferences.ts";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { deleteEmulatorSave, listEmulatorSaves } from "../../src/storage/browser/emulator-saves.ts";
import { expectPicture } from "./emulator-picture.js";
import { currentPlayer, expectResumeReturnsToPlace, reachPlace, stopGame } from "./emulator-stop-place.js";
import { selectFileInputs } from "./patcher-test-shared.js";
import { sha1Hex } from "../wasm/test-helpers.mjs";

// The homebrew ROMs are not committed. `node scripts/ensure-emulator-test-roms.mjs` downloads the
// pinned, hash-checked copies from scripts/ci/emulator-fixtures.json into vendor/test-roms/.
const BOOT_TIMEOUT_MS = 150_000;
const CASE_TIMEOUT_MS = 180_000;

const readFixture = async (name) => {
  const base64 = await server.commands.readFile(`vendor/test-roms/${name}`, "base64").catch((error) => {
    throw new Error(`Missing test fixture ${name}. Fetch the ROMs with: node scripts/ensure-emulator-test-roms.mjs`, {
      cause: error,
    });
  });
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
};

const readArchiveMember = async (archiveName, member) => {
  const archive = new File([await readFixture(archiveName)], archiveName);
  const result = await browserRuntime.compression.extract({
    extractAll: true,
    source: { fileName: archive.name, source: archive },
  });
  try {
    const entry = result.outputs.find((output) => output.fileName === member);
    if (!entry) throw new Error(`${archiveName} has no ${member}`);
    return new Uint8Array(await (await getIngestOutputBlob(entry)).arrayBuffer());
  } finally {
    await Promise.all(result.outputs.map((output) => output.dispose()));
  }
};

const ARCHIVE_MEMBERS = {
  "pce-240p-1.10.zip": "240pSuite.pce",
  "CartFriend-0.2.8.zip": "CartFriend_generic.wsc",
};

const readGameRom = async (file, playName) => {
  const member = ARCHIVE_MEMBERS[file];
  if (member) return new File([await readArchiveMember(file, member)], member);
  return new File([await readFixture(file)], playName ?? file);
};

const mountTestView = () =>
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));

const quietPageErrors = () => {
  const errors = [];
  const onError = (event) => errors.push(event.message);
  window.addEventListener("error", onError);
  onTestFinished(() => window.removeEventListener("error", onError));
  return errors;
};

const startRunning = async () => {
  await expect.poll(() => currentPlayer()?.__romWeaverGameStarted, { timeout: BOOT_TIMEOUT_MS }).toBe(true);
  await expect
    .poll(() => currentPlayer()?.EJS_emulator?.gameManager?.getFrameNum?.() ?? 0, { timeout: 30_000 })
    .toBeGreaterThan(30);
  await expectPicture(currentPlayer().EJS_emulator);
  return currentPlayer();
};

const padLabels = () =>
  [...document.querySelectorAll(".emulator-pad-host button")].map((button) => button.getAttribute("aria-label"));
const sorted = (values) => [...values].sort((left, right) => left.localeCompare(right));
const padDpads = () => document.querySelectorAll(".emulator-pad-dpad").length;

const checkSaveState = async (player) => {
  const { gameManager } = player.EJS_emulator;
  const state = gameManager.getState();
  expect(state.byteLength).toBeGreaterThan(0);
  gameManager.loadState(state);
  const framesAtLoad = gameManager.getFrameNum();
  await expect.poll(() => gameManager.getFrameNum(), { timeout: 20_000 }).toBeGreaterThan(framesAtLoad + 30);
};

/** A one-block NeoPop `.flash` save with a recognizable payload at the start of flash. */
const ngpFlashSave = () => {
  const payload = new Uint8Array([0x11, 0x22, 0x33, 0x44]);
  const bytes = new Uint8Array(8 + 8 + payload.length);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0x0053, true);
  view.setUint16(2, 1, true);
  view.setUint32(4, bytes.length, true);
  view.setUint32(8, 0x200000, true);
  view.setUint16(12, payload.length, true);
  bytes.set(payload, 16);
  return bytes;
};

const savedBytes = (size, fill) => new Uint8Array(size).fill(fill);

const SYSTEMS = [
  {
    core: "atari2600",
    file: "testbr.a26",
    labels: ["Fire", "Select", "Reset"],
    dpads: 1,
    save: null,
  },
  {
    core: "pce",
    file: "pce-240p-1.10.zip",
    labels: ["I", "II", "Select", "Run"],
    dpads: 1,
    save: { bytes: savedBytes(0x2000, 0x5a), name: "Save.srm" },
  },
  {
    core: "vb",
    file: "cycle-test.zip",
    labels: ["A", "B", "L", "R", "Select", "Start"],
    dpads: 2,
    save: { bytes: savedBytes(0x2000, 0x6b), name: "Save.srm" },
  },
  {
    core: "ngp",
    file: "asteroids.ngp",
    labels: ["A", "B", "Option"],
    dpads: 1,
    save: { bytes: ngpFlashSave(), name: "Save.flash" },
  },
  {
    core: "ws",
    file: "CartFriend-0.2.8.zip",
    labels: ["A", "B", "Rotate screen", "Start"],
    dpads: 2,
    save: { bytes: savedBytes(0x10000, 0x7c), name: "Save.srm" },
  },
  {
    core: "sega32x",
    file: "240pSuite_32X_1.0.32x",
    playName: "240pSuite_32X_1.0.bin",
    labels: ["X", "Y", "Z", "A", "B", "C", "Mode", "Start"],
    dpads: 1,
    save: { bytes: savedBytes(0x1000, 0x8d), name: "Save.srm" },
  },
];

const closeGame = () => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
};

afterEach(async () => {
  closeGame();
  localStorage.removeItem(PAD_PREFERENCES_KEY);
  for (const { gameId } of await listEmulatorSaves()) await deleteEmulatorSave(gameId);
});

test.each(SYSTEMS)(
  "Test boots a $core homebrew ROM to a picture, shows its pad, and saves and loads state and saves",
  async ({ core, file, playName, labels, dpads, save }) => {
    expect(crossOriginIsolated).toBe(true);
    localStorage.setItem(PAD_PREFERENCES_KEY, JSON.stringify({ mode: "on" }));
    const errors = quietPageErrors();
    mountTestView();
    const rom = await readGameRom(file, playName);
    const files = save ? [rom, new File([save.bytes], save.name)] : [rom];
    selectFileInputs(document.getElementById("emulator-test-file-input"), files);

    const player = await startRunning();
    expect(player.EJS_core).toBe(core);
    expect(screen.queryByRole("alert")?.textContent).toBeUndefined();
    await expect.poll(padLabels, { timeout: 15_000 }).toEqual(expect.arrayContaining(labels));
    expect(sorted(new Set(padLabels()))).toEqual(sorted(labels));
    await expect.poll(padDpads).toBe(dpads);

    if (save) {
      await expect.poll(() => screen.queryByText(/^Save loaded/)?.textContent, { timeout: 30_000 }).toBeDefined();
      if (core === "ngp") {
        const flashPath = player.EJS_emulator.gameManager.getSaveFilePath().replace(/\.srm$/, ".flash");
        const saved = player.EJS_emulator.gameManager.FS.readFile(flashPath);
        expect([...saved]).toEqual([...save.bytes]);
        // __romWeaverTakeSave reads the live flash from the core's Mednafen state.
        const liveSave = player.__romWeaverTakeSave();
        expect(liveSave).toMatchObject({ kind: "save-sram" });
        const flash = liveSave.data;
        expect(ArrayBuffer.isView(flash)).toBe(true);
        const view = new DataView(flash.buffer, flash.byteOffset, flash.byteLength);
        expect(view.getUint16(0, true)).toBe(0x0053);
        expect(view.getUint16(2, true)).toBeLessThanOrEqual(256);
        expect(view.getUint32(4, true)).toBe(flash.length);
        expect([...flash]).toEqual([...save.bytes]);
      } else {
        const { gameManager } = player.EJS_emulator;
        const savePath = gameManager.getSaveFilePath();
        expect(savePath).toBeTruthy();
        expect([...gameManager.FS.readFile(savePath)]).toEqual([...save.bytes]);
      }
    }

    await checkSaveState(player);

    expect(screen.queryByRole("alert")?.textContent).toBeUndefined();
    expect(errors).toEqual([]);
  },
  CASE_TIMEOUT_MS,
);

test.each(SYSTEMS)(
  "Resume returns to the place where Stop left a $core game",
  async ({ file, playName }) => {
    const rom = await readGameRom(file, playName);
    const openGame = () => {
      mountTestView();
      selectFileInputs(document.getElementById("emulator-test-file-input"), [rom]);
    };
    openGame();
    await startRunning();
    await reachPlace();
    const { checksum } = getEmulatorSessionState().entries[0];
    await stopGame();
    const reopen = () => {
      closeGame();
      openGame();
    };
    await expectResumeReturnsToPlace(checksum, { reopen, timeout: BOOT_TIMEOUT_MS });
  },
  CASE_TIMEOUT_MS,
);

test(
  "Test loads a Mega Drive save before boot when PicoDrive is selected",
  async () => {
    const bytes = await readFixture("240pSuite_32X_1.0.32x");
    bytes.set(new TextEncoder().encode("SEGA GENESIS"), 0x100);
    const checksum = await sha1Hex(bytes);
    const identity = createEmulatorGameIdentity({ checksum, core: "segaMD", fileName: "240pSuite_32X_1.0.md" });
    const settingsKey = `ejs-${identity.gameId}-segaMD-${identity.gameName}-settings`;
    localStorage.setItem(settingsKey, JSON.stringify({ settings: { retroarch_core: "picodrive" } }));
    onTestFinished(() => localStorage.removeItem(settingsKey));
    localStorage.setItem(PAD_PREFERENCES_KEY, JSON.stringify({ mode: "on" }));
    const errors = quietPageErrors();
    mountTestView();
    const save = savedBytes(0x1000, 0x8d);
    selectFileInputs(document.getElementById("emulator-test-file-input"), [
      new File([bytes], "240pSuite_32X_1.0.md"),
      new File([save], "Save.srm"),
    ]);

    const player = await startRunning();
    expect(player.EJS_core).toBe("segaMD");
    expect(player.EJS_emulator.getCore()).toBe("picodrive");
    await expect.poll(() => screen.queryByText(/^Save loaded/)?.textContent, { timeout: 30_000 }).toBeDefined();
    const { gameManager } = player.EJS_emulator;
    const savePath = gameManager.getSaveFilePath();
    expect(savePath).toBe(`/data/saves/PicoDrive/${checksum}.srm`);
    // Wait for a save check: a blank core SRAM would overwrite the stored save.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect([...gameManager.FS.readFile(savePath)]).toEqual([...save]);
    expect(screen.queryByRole("alert")?.textContent).toBeUndefined();
    expect(errors).toEqual([]);
  },
  CASE_TIMEOUT_MS,
);

const extractPceFile = () => readArchiveMember("pce-240p-1.10.zip", "240pSuite.pce");

test(
  "Test boots a SuperGrafx .sgx file in the PC Engine core",
  async () => {
    localStorage.setItem(PAD_PREFERENCES_KEY, JSON.stringify({ mode: "on" }));
    const errors = quietPageErrors();
    mountTestView();
    selectFileInputs(document.getElementById("emulator-test-file-input"), [
      new File([await extractPceFile()], "240pSuite.sgx"),
    ]);

    const player = await startRunning();
    expect(player.EJS_core).toBe("pce");
    expect(player.EJS_gameName).toMatch(/\.sgx$/);
    expect(player.EJS_gameUrl).toMatch(/#\/[a-f0-9]{40}\.sgx$/);
    expect(screen.queryByRole("alert")?.textContent).toBeUndefined();
    await expect.poll(() => padLabels(), { timeout: 15_000 }).toEqual(expect.arrayContaining(["I", "II", "Run"]));
    await checkSaveState(player);
    expect(errors).toEqual([]);
  },
  CASE_TIMEOUT_MS,
);
