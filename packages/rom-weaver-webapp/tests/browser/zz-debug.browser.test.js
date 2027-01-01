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
const VARIANTS = [
  ["segaGG", "now.gg", gg],
  ["segaGG", "ram.gg", patch(ramMark, 0x7ff0, new TextEncoder().encode("TMR SEGA"))],
  ["segaGG", "md-inside.gg", md],
  ["segaGG", "big.gg", pad(gg, 0x20000)],
  ["segaGG", "as-sms.sms", gg],
  ["segaMD", "as-gg.gg", gg],
  ["psp", "now.elf", roms.buildPspElf()],
];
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
test.each(VARIANTS)("%s %s", async (core, fileName, rom) => {
  const out = {};
  const { gameId, gameName } = createEmulatorGameIdentity({ checksum: "c".repeat(40), core, fileName });
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "width:640px;height:480px";
  iframe.srcdoc = createEmulatorDocument("/emulatorjs/data/", createEmulatorGameUrl(new Blob([rom])), gameName, core, { gameId, headless: true });
  document.body.append(iframe);
  const player = iframe.contentWindow;
  try {
    for (let i = 0; i < 80 && !(player.EJS_emulator?.gameManager?.getFrameNum?.() > 120); i += 1) await sleep(250);
    const emulator = player.EJS_emulator;
    const { gameManager } = emulator;
    out.frames = gameManager.getFrameNum();
    out.core = emulator.getCore?.();
    out.file = emulator.fileName;
    out.root = gameManager.FS.readdir("/").filter((n) => /gg|sms|md|elf|bin|content|data/i.test(n));
    out.dims = ["width", "height", "aspect"].map((k) => gameManager.getVideoDimensions(k));
    out.canvas = await new Promise((resolve) => player.requestAnimationFrame(() => resolve(summary(emulator.frontend?.canvas ?? emulator.canvas))));
    if (core !== "psp") {
      const png = await Promise.race([gameManager.screenshot(), sleep(5000)]);
      if (png) out.shot = summary(await createImageBitmap(new Blob([png], { type: "image/png" })));
      const state = gameManager.getState();
      out.state = { size: state.length, magic: new TextDecoder("latin1").decode(state.slice(0, 32)).replace(/[^ -~]/g, "."), tile: has(state, [15, 0, 0, 0, 15, 0, 0, 0, 15, 0, 0, 0]), ram: has(state, [0x5a, 0x5a, 0x5a, 0x5a]) };
    }
  } catch (error) {
    out.thrown = String(error);
  }
  iframe.remove();
  console.log(`DBG ${core} ${fileName} ${JSON.stringify(out)}`);
}, 60_000);
