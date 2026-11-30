import { expect, it } from "vitest";
import { createRomWeaverCommand } from "../../src/wasm/rom-weaver-command.ts";
import {
  assertRunJsonSucceeded,
  getGuestFileSize,
  joinGuestPath,
  withTempFixture,
  writeGuestFile,
} from "./test-helpers.mjs";

const SECTOR_BYTES = 2352;
const SECTORS = 600;
const PANIC_TRACE = /\[rom-weaver-panic\]|wasi\.start threw/;

const cueFor = (bin) =>
  new TextEncoder().encode(`FILE "${bin}" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n`);

// The runner reserves workers for the CHD writer's threads, using the playlist thread budget.
it("playlist --compress to a .zip compresses each CD disc to CHD without a wasm trap", async () => {
  await withTempFixture(async ({ dir, opfsHandle, worker }) => {
    const inputs = [];
    for (const disc of [1, 2]) {
      const stem = `Game (Disc ${disc})`;
      await writeGuestFile(opfsHandle, joinGuestPath(dir, `${stem}.bin`), new Uint8Array(SECTOR_BYTES * SECTORS));
      await writeGuestFile(opfsHandle, joinGuestPath(dir, `${stem}.cue`), cueFor(`${stem}.bin`));
      inputs.push(joinGuestPath(dir, `${stem}.cue`));
    }
    const outputPath = joinGuestPath(dir, "Game.zip");
    const trace = [];
    const result = await worker.runJson(
      createRomWeaverCommand("playlist", { compress: true, input: inputs, output: outputPath }),
      {
        onTraceNonJsonLine: (line) => trace.push(String(line)),
      },
    );
    expect(trace.filter((line) => PANIC_TRACE.test(line))).toEqual([]);
    assertRunJsonSucceeded(result, { command: "playlist" });
    expect(await getGuestFileSize(opfsHandle, outputPath)).toBeGreaterThan(0);
  });
}, 60_000);
