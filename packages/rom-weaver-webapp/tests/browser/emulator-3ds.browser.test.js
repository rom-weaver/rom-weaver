import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, onTestFinished, test } from "vitest";
import { browserRuntime } from "../../src/platform/browser/workflow-runtime.ts";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { build3dsCciTestProgram, build3dsxTestProgram } from "./emulator-3ds-fixture.js";
import { selectFileInputs } from "./patcher-test-shared.js";

/** What the core printed, so a failure says why Azahar did not load the game. */
const coreLog = [];

// 3DS games load on Test only while alpha tools are on.
beforeEach(() => {
  const { dataset } = document.documentElement;
  const alphaToolsBefore = dataset.alphaToolsEnabled;
  dataset.alphaToolsEnabled = "true";
  return () => {
    if (alphaToolsBefore === undefined) delete dataset.alphaToolsEnabled;
    else dataset.alphaToolsEnabled = alphaToolsBefore;
  };
});

afterEach(() => {
  coreLog.length = 0;
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
});

const BOOT_TIMEOUT_MS = 90_000;
/** Frames the core has to run past its start, so a core that starts and then stops still fails. */
const RUNNING_FRAMES = 30;

/**
 * Azahar keeps drawing empty frames after it fails to load a game, so a frame
 * count alone cannot show that the game runs. Its save state stays empty until
 * a game has loaded, and EmulatorJS throws on an empty one.
 */
const azaharLoadedGame = (emulator) => {
  try {
    return emulator.gameManager.getState().byteLength > 0;
  } catch {
    return false;
  }
};

/** Keep what the core printed; the 3DS player turns EmulatorJS debug mode on so it prints at all. */
const captureCoreLog = (player) => {
  if (!player?.EJS_emulator || player.__romWeaverTestCoreLog) return;
  player.__romWeaverTestCoreLog = true;
  const log = player.console.log.bind(player.console);
  player.console.log = (...args) => {
    coreLog.push(args.map(String).join(" "));
    log(...args);
  };
};

/**
 * RetroArch repeats the screen-size line every frame while the player has no
 * size, and Azahar lists its whole save folder at start, so both would bury
 * the lines that say why a game did not load.
 */
const LOG_NOISE = /Could not get screen dimensions|\[DIR\]|\/data\/saves\//;
const LOG_SIGNAL =
  /libretro|SET_MESSAGE|Loader|Filesystem|Service_FS|Frontend|<(Error|Critical|Warning)>|error|fail|critical|encrypt/i;

const coreErrors = () =>
  [...new Set(coreLog.filter((line) => LOG_SIGNAL.test(line) && !LOG_NOISE.test(line)))].slice(-40).join("\n");

const currentPlayer = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;

/**
 * Where the player stands: `running` once the core has loaded the game and
 * drawn frames past its start, `failed: …` with the player's own error text,
 * else `loading: …`.
 */
const playerState = () => {
  const alert = screen.queryByRole("alert")?.textContent;
  if (alert) return `failed: ${alert}`;
  const player = currentPlayer();
  captureCoreLog(player);
  const emulator = player?.EJS_emulator;
  const text = player?.document.querySelector(".ejs_loading_text")?.textContent?.trim() || "";
  if (emulator?.failedToStart) return `failed: ${text}`;
  if (!player?.__romWeaverGameStarted) return `loading: ${text}`;
  const frames = emulator.gameManager?.getFrameNum?.() ?? 0;
  if (frames <= RUNNING_FRAMES) return `started: ${frames} frames`;
  if (azaharLoadedGame(emulator)) return "running";
  return `failed: Azahar ran frames but has no game state. Core log:\n${coreErrors()}`;
};

const compressZ3ds = async (source, outputName) => {
  const result = await browserRuntime.compression.create({
    fileName: source.name,
    format: "z3ds",
    options: { threads: 1 },
    outputName,
    source: { fileName: source.name, source },
  });
  try {
    return new File([await browserRuntime.publicOutput.getBlob(result.output)], outputName);
  } finally {
    await result.output.dispose().catch(() => undefined);
  }
};

const fixtures = {
  "3ds": () => new File([build3dsCciTestProgram()], "Boot Test.3ds"),
  "3dsx": () => new File([build3dsxTestProgram()], "Boot Test.3dsx"),
  z3dsx: () => compressZ3ds(new File([build3dsxTestProgram()], "Boot Test.3dsx"), "Boot Test.z3dsx"),
  zcci: () => compressZ3ds(new File([build3dsCciTestProgram()], "Boot Test.cci"), "Boot Test.zcci"),
};

test.each(Object.keys(fixtures))(
  "Test ROM runs a .%s program in Azahar without holding the file in memory",
  async (extension) => {
    const rom = await fixtures[extension]();
    render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
    selectFileInputs(document.getElementById("emulator-test-file-input"), [rom]);
    await expect.poll(playerState, { interval: 250, timeout: BOOT_TIMEOUT_MS }).toMatch(/^(running|failed: .*)$/s);
    expect(playerState()).toBe("running");
    const emulator = currentPlayer().EJS_emulator;
    const gameFile = emulator.gameManager.FS.lookupPath(`/${emulator.fileName}`).node;
    expect({ heldBytes: gameFile.contents?.length ?? 0, sizeBytes: gameFile.usedBytes }).toEqual({
      heldBytes: 0,
      sizeBytes: rom.size,
    });
  },
  BOOT_TIMEOUT_MS + 30_000,
);

test.each(["3ds", "zcci"])("Test ROM does not play a .%s game while alpha tools are off", async (extension) => {
  document.documentElement.dataset.alphaToolsEnabled = "false";
  const rom = await fixtures[extension]();
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  selectFileInputs(document.getElementById("emulator-test-file-input"), [rom]);
  await screen.findByText(/No emulator core is available for this file/, {}, { timeout: BOOT_TIMEOUT_MS });
  expect(getEmulatorSessionState().entries).toHaveLength(0);
});

test(
  "the player repeats the 3DS core's speed line on the page's console",
  async () => {
    // The app log records this page's console, not the player frame's.
    const perfLines = [];
    const nativeInfo = console.info;
    console.info = (...args) => {
      if (typeof args[0] === "string" && args[0].startsWith("[azahar-perf]")) perfLines.push(args[0]);
      nativeInfo.apply(console, args);
    };
    onTestFinished(() => {
      console.info = nativeInfo;
    });
    render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
    selectFileInputs(document.getElementById("emulator-test-file-input"), [fixtures["3dsx"]()]);
    await expect.poll(() => perfLines.length, { timeout: BOOT_TIMEOUT_MS }).toBeGreaterThan(0);
    expect(perfLines[0]).toMatch(
      /^\[azahar-perf\] speed \d+% \(\d+\.\d fps\), busy ms\/frame CPU \d+\.\d GPU \d+\.\d audio \d+\.\d, .*, cores \d+$/,
    );
  },
  BOOT_TIMEOUT_MS + 30_000,
);

test("Test ROM stops an encrypted 3DS game with a message instead of a black screen", async () => {
  const bytes = build3dsCciTestProgram();
  // Clear the NCCH no-crypto flag of the partition at 0x4000.
  bytes[0x4000 + 0x18f] &= ~0x04;
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  selectFileInputs(document.getElementById("emulator-test-file-input"), [new File([bytes], "Encrypted.3ds")]);
  await expect.poll(playerState, { interval: 250, timeout: BOOT_TIMEOUT_MS }).toMatch(/^failed: .*encrypted/s);
});

test("Test ROM shows Azahar's own reason when the core cannot load a 3DS game", async () => {
  const bytes = build3dsCciTestProgram();
  // Rename the ExeFS `.code` section at 0x4a00, so Azahar finds no program to load.
  bytes.set([0x2e, 0x6e, 0x6f, 0x6e, 0x65], 0x4000 + 0xa00);
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  selectFileInputs(document.getElementById("emulator-test-file-input"), [new File([bytes], "No Code.3ds")]);
  await expect.poll(playerState, { interval: 250, timeout: BOOT_TIMEOUT_MS }).toMatch(/^failed: /s);
  expect(playerState()).toMatch(/could not start this game/);
  expect(currentPlayer()?.__romWeaverCoreError).toMatch(/\S/);
});

/** The URLs that EmulatorJS keeps in its IndexedDB download cache. */
const cachedEmulatorUrls = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open("EmulatorJS-Cache");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("cache")) {
        db.close();
        resolve([]);
        return;
      }
      const all = db.transaction("cache", "readonly").objectStore("cache").getAll();
      all.onerror = () => reject(all.error);
      all.onsuccess = () => {
        db.close();
        resolve(all.result.map((item) => item?.url).filter(Boolean));
      };
    };
  });

test(
  "Test ROM keeps no copy of the Azahar core in the EmulatorJS cache",
  async () => {
    render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
    selectFileInputs(document.getElementById("emulator-test-file-input"), [fixtures["3ds"]()]);
    await expect.poll(playerState, { interval: 250, timeout: BOOT_TIMEOUT_MS }).toMatch(/^(running|failed: .*)$/s);
    expect(playerState()).toBe("running");
    expect(await cachedEmulatorUrls()).toEqual([]);
  },
  BOOT_TIMEOUT_MS + 30_000,
);
