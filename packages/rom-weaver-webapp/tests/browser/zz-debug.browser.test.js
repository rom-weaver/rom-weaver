import { test } from "vitest";
import { createEmulatorDocument, createEmulatorGameIdentity } from "../../src/public/react/components/emulator-document.ts";
import { summarizeFrameColors } from "../../src/public/react/components/emulator-boot-check.ts";
import { createEmulatorGameUrl } from "../../src/public/react/emulator-game-urls.ts";
import * as roms from "./emulator-core-fixtures.js";

const patch = (bytes, offset, values) => {
  const copy = bytes.slice();
  copy.set(values, offset);
  return copy;
};
const gg = roms.buildMasterSystemRom();
const md = roms.buildGenesisRom();
const pad = (bytes, size) => patch(new Uint8Array(size), 0, bytes);
// writes 0x5a to $c000, then loops
const ramMark = patch(new Uint8Array(0x8000), 0, [0xf3, 0x3e, 0x5a, 0x32, 0x00, 0xc0, 0x32, 0x01, 0xc0, 0x32, 0x02, 0xc0, 0x32, 0x03, 0xc0, 0x18, 0xfe]);
const sizes = [[256, 240], [256, 240], [320, 240], [480, 272], [640, 480], [300, 200], [400, 600]];
const VARIANTS = sizes.map(([width, height], index) => ["psp", `s${width}x${height}-${index}.elf`, roms.buildPspElf(), { width, height, shot: true }]);
const has = (bytes, needle) => {
  outer: for (let i = 0; i + needle.length <= bytes.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) if (bytes[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const summary = (source) => {
  const { width, height } = source;
  const context = new OffscreenCanvas(width, height).getContext("2d");
  context.drawImage(source, 0, 0);
  return { width, height, ...summarizeFrameColors(context.getImageData(0, 0, width, height)) };
};
test.each(VARIANTS)("%s %s", async (core, fileName, rom, { shot, late, width, height }) => {
  const out = { log: [] };
  let { gameId, gameName } = createEmulatorGameIdentity({ checksum: "c".repeat(40), core, fileName });
  if (core === "segaGG") gameName += ".gg";
  const iframe = document.createElement("iframe");
  iframe.style.cssText = `width:${width}px;height:${height}px`;
  iframe.srcdoc = createEmulatorDocument("/emulatorjs/data/", createEmulatorGameUrl(new Blob([rom])), gameName, core, { gameId, headless: true });
  const frames = () => {
    try { return iframe.contentWindow.EJS_emulator.gameManager.getFrameNum(); } catch (error) { return String(error).slice(0, 60); }
  };
  const start = performance.now();
  const note = (text) => out.log.push(`${Math.round(performance.now() - start)}ms f=${frames()} ${text}`);
  document.body.append(iframe);
  const listen = () => {
    const player = iframe.contentWindow;
    player.addEventListener("error", (event) => note(`error ${event.message} ${event.error?.message} ${event.error?.filename?.slice(-40)}:${event.error?.lineno}:${event.error?.colno}`));
    player.addEventListener("unhandledrejection", (event) => note(`reject ${event.reason?.stack?.slice(0, 1200)}`));
  };
  iframe.addEventListener("load", listen);
  const ready = (count) => typeof frames() === "number" && frames() > count;
  try {
    for (let i = 0; i < 80 && !ready(late ? 600 : 60); i += 1) await sleep(250);
    const player = iframe.contentWindow;
    const emulator = player.EJS_emulator;
    const look = () => new Promise((resolve) => player.requestAnimationFrame(() => resolve(JSON.stringify(summary(emulator.frontend?.canvas ?? emulator.canvas)))));
    note(`canvas ${await look()}`);
    if (shot) {
      const png = await Promise.race([emulator.gameManager.screenshot(), sleep(5000)]);
      note(png ? `shot ${JSON.stringify(summary(await createImageBitmap(new Blob([png], { type: "image/png" }))))}` : "no shot");
    }
    for (let i = 0; i < 2; i += 1) { await sleep(700); note(`canvas ${await look()}`); }
  } catch (error) {
    note(`thrown ${error.stack}`);
  }
  note("removing");
  iframe.remove();
  for (const line of out.log) console.log(`DBG ${core} ${fileName} ${line}`);
}, 90_000);
