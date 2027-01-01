import { test } from "vitest";
import { runEmulatorBootCheck } from "../../src/public/react/components/emulator-boot-check.ts";
import * as roms from "./emulator-core-fixtures.js";

const patch = (bytes, offset, values) => {
  const copy = bytes.slice();
  copy.set(values, offset);
  return copy;
};
const word = (bytes, offset, value) => {
  const copy = bytes.slice();
  new DataView(copy.buffer).setUint32(offset, value >>> 0, true);
  return copy;
};
const psp = roms.buildPspElf();
const code = (index) => 0x100 + index * 4;
const gg = roms.buildMasterSystemRom();
const VARIANTS = [
  ["psp", "now.elf", psp],
  ["psp", "no-display-call.elf", word(psp, code(14), 0)],
  ["psp", "no-fill.elf", word(psp, code(5), 0)],
  ["psp", "fill-cached.elf", word(psp, code(0), 0x3c080400)],
  ["psp", "fb-cached.elf", word(psp, code(10), 0x3c040400)],
  ["psp", "vblank-sync.elf", word(psp, code(13), 0x24070000)],
  ["segaGG", "now.gg", gg],
  ["segaGG", "region.gg", patch(gg, 0x7fff, [0x70])],
  ["segaGG", "region-sms.gg", patch(gg, 0x7fff, [0x4c])],
  ["segaGG", "bright.gg", patch(gg, 0x80 + 22, [0xff, 0x0f, 0x0f, 0x00])],
  ["segaGG", "late-display.gg", patch(gg, 0x80 + 4, [0xfe, 0x82])],
  ["segaMS", "now.sms", gg],
];
test.each(VARIANTS)("%s %s", async (core, fileName, rom) => {
  const startedAt = performance.now();
  let result;
  try {
    result = await runEmulatorBootCheck({
      checksum: "b".repeat(40),
      core,
      dataUrl: "/emulatorjs/data/",
      fileName,
      rom: new Blob([rom]),
      timeoutMs: 20_000,
    });
  } catch (error) {
    result = { thrown: String(error) };
  }
  console.log(`DBG ${core} ${fileName} ${Math.round(performance.now() - startedAt)}ms ${JSON.stringify(result)}`);
}, 60_000);
