import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, test } from "vitest";
import { createEmulatorDocument, createEmulatorGameIdentity } from "../../src/public/react/components/emulator-document.ts";
import { createEmulatorGameUrl } from "../../src/public/react/emulator-game-urls.ts";
import { addEntry, disposeEntry } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { showPlayer } from "./emulator-core-controls.js";
import * as roms from "./emulator-core-fixtures.js";

beforeEach(showPlayer);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const lines = [];
let start = 0;
const note = (text) => lines.push(`${Math.round(performance.now() - start)}ms ${text}`);
const channel = new BroadcastChannel("pspdbg");
channel.onmessage = ({ data }) => note(data);
afterEach((context) => {
  for (const line of lines.splice(0)) for (const part of String(line).split("\n")) console.log(`DBG ${context.task.name} ${part}`);
});
const shoot = async (player) => {
  const { gameManager } = player.EJS_emulator;
  note(`before shot f=${gameManager.getFrameNum()}`);
  const png = await Promise.race([gameManager.screenshot(), sleep(3000)]);
  note(png ? `shot ${png.length}` : "no shot");
};

test.each([0, 1, 2, 3])("player%s", async (n) => {
  start = performance.now();
  const rom = new File([roms.buildPspElf()], "LOOP.elf");
  const id = `psp${n}`;
  addEntry({ id, blob: rom, checksum: "ab".repeat(20), core: "psp", fileName: "LOOP.elf", sizeBytes: rom.size, source: "local" });
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  const player = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;
  for (let i = 0; i < 100 && !player()?.__romWeaverGameStarted; i += 1) await sleep(200);
  note("started");
  await sleep(3000);
  await shoot(player());
  await sleep(500);
  cleanup();
  disposeEntry(id);
}, 60_000);

test.each([[256, 240, 1], [256, 240, 2], [256, 240, 3], [320, 240, 1], [640, 480, 1]])("frame%sx%s %s", async (width, height, old) => {
  start = performance.now();
  const { gameId, gameName } = createEmulatorGameIdentity({ checksum: "c".repeat(40), core: "psp", fileName: "a.elf" });
  const iframe = document.createElement("iframe");
  iframe.style.cssText = `width:${width}px;height:${height}px`;
  let html = createEmulatorDocument("/emulatorjs/data/", createEmulatorGameUrl(new Blob([roms.buildPspElf()])), gameName, "psp", { gameId, headless: true });
  iframe.srcdoc = html;
  document.body.append(iframe);
  iframe.addEventListener("load", () => iframe.contentWindow.addEventListener("error", (e) => note("ERR " + e.message)));
  const frames = () => { try { return iframe.contentWindow.EJS_emulator.gameManager.getFrameNum(); } catch { return 0; } };
  for (let i = 0; i < 80 && frames() < 60; i += 1) await sleep(200);
  await sleep(1500);
  await shoot(iframe.contentWindow);
  iframe.remove();
}, 60_000);
