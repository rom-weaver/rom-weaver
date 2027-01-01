import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { server } from "vitest/browser";
import { configureLogger } from "../../src/lib/logging.ts";
import { PS2_CORE } from "../../src/public/react/components/emulatorjs.ts";
import { addEntry, disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { getLogEntries, installLogStore } from "../../src/webapp/log-store.ts";
import teapotUrl from "../fixtures/ps2/teapot.chd?url";
import { build3dsxTestProgram } from "./emulator-3ds-fixture.js";

// What the real cores print reaches the log that the Log panel shows and copies.

const START_TIMEOUT_MS = 90_000;

const teapot = async () => (await fetch(teapotUrl)).blob();
const hello = async () => (await fetch("/hello-world.nes")).blob();
const gameCubeDol = async () => {
  const base64 = await server.commands.readFile("vendor/test-roms/gxtest.dol", "base64");
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
};
const notAGame = () => new Uint8Array(100_000).fill(0x41);

beforeEach(() => {
  installLogStore();
  const { dataset } = document.documentElement;
  const before = dataset.alphaToolsEnabled;
  dataset.alphaToolsEnabled = "true";
  return () => {
    if (before === undefined) delete dataset.alphaToolsEnabled;
    else dataset.alphaToolsEnabled = before;
  };
});

afterEach(() => {
  cleanup();
  configureLogger({ level: "warn" });
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
});

const openGame = async (core, fileName, build) => {
  const rom = new File([await build()], fileName);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(fileName)));
  const checksum = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const firstId = (getLogEntries().at(-1)?.id ?? 0) + 1;
  addEntry({ blob: rom, checksum, core, fileName, id: fileName, sizeBytes: rom.size, source: "local" });
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  return () =>
    getLogEntries()
      .filter(({ id, namespace }) => id >= firstId && namespace === `emulator:${core}`)
      .map(({ level, message }) => `${level} ${message}`);
};

test.each([
  ["nes", "hello.nes", hello, [/^debug \[INFO\] \[Core\] Geometry: 256x/]],
  [
    "dolphin",
    "gxtest.dol",
    gameCubeDol,
    [/^debug .*SCM Git revision: [0-9a-f]{40}/, /^debug .*Booting from executable/],
  ],
  ["3ds", "loop.3dsx", build3dsxTestProgram, [/^debug .*Starting Azahar RetroArch game/, /^debug .*GL_VERSION: /]],
  [PS2_CORE, "teapot.chd", teapot, [/^debug PCSX2 /, /^debug ELF cdrom0:.* is executing/]],
])(
  "the %s core's own lines are in the app log at the debug level",
  async (core, fileName, build, expected) => {
    configureLogger({ level: "debug" });
    const readLines = await openGame(core, fileName, build);
    for (const line of expected) {
      await expect.poll(readLines, { timeout: START_TIMEOUT_MS }).toContainEqual(expect.stringMatching(line));
    }
    expect(readLines().filter((line) => line.startsWith("error "))).toEqual([]);
    expect(readLines().filter((line) => line.startsWith("trace "))).toEqual([]);
  },
  START_TIMEOUT_MS + 30_000,
);

// Only the cores that rom-weaver builds have more to say here. They leave these lines out below the trace level.
test.each([
  ["dolphin", "gxtest-trace.dol", gameCubeDol, /^trace .* D\[COMMON\]: CreateFullPath: /],
  ["3ds", "loop-trace.3dsx", build3dsxTestProgram, /^trace .*Common\.Filesystem <Trace> .*CreateFullPath/],
  [PS2_CORE, "teapot-trace.chd", teapot, /^debug IOP resetting main memory/],
])(
  "the trace level makes the %s core say more",
  async (core, fileName, build, expected) => {
    configureLogger({ level: "trace" });
    const readLines = await openGame(core, fileName, build);
    await expect.poll(readLines, { timeout: START_TIMEOUT_MS }).toContainEqual(expect.stringMatching(expected));
  },
  START_TIMEOUT_MS + 30_000,
);

test.each([
  // Without an early end, these two crash the whole page.
  ["nes", "broken.nes", /Not an iNES file[\s\S]*Failed to load content/],
  ["n64", "broken.z64", /Failed to load content/],
  ["psx", "broken.bin", /invalid CD image[\s\S]*Failed to load content/],
  ["dolphin", "broken.iso", /Could not boot[\s\S]*Failed to load content/],
  ["3ds", "broken.3ds", /SET_MESSAGE: Failed to load ROM/],
  [PS2_CORE, "broken-ps2.iso", /Failed to get ELF name/],
])(
  "at the default level, the %s core says in the app log why it could not read a game",
  async (core, fileName, reason) => {
    configureLogger({ level: "info" });
    const readLines = await openGame(core, fileName, notAGame);
    await expect.poll(readLines, { timeout: START_TIMEOUT_MS }).not.toEqual([]);
    const [line] = readLines();
    expect(line).toMatch(/^warn The core's warnings and errors before the game failed:\n/);
    expect(line).toMatch(reason);
  },
  START_TIMEOUT_MS + 30_000,
);
