import { expect, test } from "vitest";
import { commands, server } from "vitest/browser";
import { loadEmulatorRom as loadOld } from "../../src/public/react/components/emulator-load-rom-old.ts";
import { loadEmulatorRom as loadNew } from "../../src/public/react/components/emulator-load-rom.ts";
import { deleteEmulatorSave, writeEmulatorSave } from "../../src/storage/browser/emulator-saves.ts";

const FILES = [
  ["small.gba", 9], ["small-gba.zip", 9], ["small.nes", 9],
  ["small (Track 1).bin", 9], ["small merged.bin", 9], ["small.chd", 9], ["small-bin.zip", 9], ["small-chd.zip", 9],
  ["big (Track 1).bin", 5], ["big merged.bin", 5], ["big.chd", 7], ["big-bin.zip", 3], ["big-chd.zip", 3],
  ["gcbig.iso", 9], ["gcbig.rvz", 9], ["gc-rvz.zip", 3],
];
const other = "f".repeat(40);
const input = document.createElement("input");
input.type = "file";
input.id = "bench-file";
document.body.append(input);

const time = async (load, file) => {
  const start = performance.now();
  const loaded = await load(file, file.name);
  const ms = performance.now() - start;
  await loaded.release?.();
  return { loaded, ms };
};
const median = (list) => Math.round([...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] * 10) / 10;
const range = (list) => `${Math.round(Math.min(...list))}-${Math.round(Math.max(...list))}`;

test.each(FILES)("bench %s", { timeout: 600_000 }, async (name, runs) => {
  await commands.benchFile("#bench-file", name);
  await expect.poll(() => input.files[0]?.name).toBe(name);
  const file = input.files[0];
  const times = { old: [], new: [], newOther: [] };
  let ids;
  await deleteEmulatorSave(other);
  await time(loadOld, file);
  await time(loadNew, file);
  for (let run = 0; run < runs; run += 1) {
    const order = run % 2 ? ["new", "old"] : ["old", "new"];
    for (const kind of order) {
      const { loaded, ms } = await time(kind === "old" ? loadOld : loadNew, file);
      times[kind].push(ms);
      ids = { ...ids, [kind]: loaded.checksum.slice(0, 10) };
    }
  }
  // Another game's save makes the new code look for this file's earlier save.
  await writeEmulatorSave({ gameId: other, gameName: other, label: "x", sram: new Uint8Array(8), updatedAt: 1 });
  for (let run = 0; run < runs; run += 1) times.newOther.push((await time(loadNew, file)).ms);
  await deleteEmulatorSave(other);
  console.log(
    `BENCH|${server.browser}|${name}|${file.size}|old ${median(times.old)} (${range(times.old)})|new ${median(times.new)} (${range(times.new)})|new+othersaves ${median(times.newOther)} (${range(times.newOther)})|${ids.old}|${ids.new}`,
  );
});
