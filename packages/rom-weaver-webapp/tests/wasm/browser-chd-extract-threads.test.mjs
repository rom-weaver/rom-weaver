import { expect, it } from "vitest";
import { MAX_BROWSER_THREAD_POOL_SIZE } from "../../src/wasm/browser-wasi-thread-sizing.ts";
import { createRomWeaverCommand } from "../../src/wasm/rom-weaver-command.ts";
import {
  assertRunJsonSucceeded,
  extractWithinThreadPool,
  joinGuestPath,
  withTempFixture,
  writeGuestFile,
} from "./test-helpers.mjs";

const CD_SECTOR_BYTES = 2352;
// `extractWithinThreadPool` counts spawns, so each image MUST decode in one batch.
// 400 CD hunks of 8 frames: one decode batch, which splits into one chunk per decode thread.
const CD_SECTORS = 3200;
// 1,024 raw hunks of 4 KiB: also one decode batch.
const RAW_BYTES = 4 * 1024 * 1024;

function nextSeed(seed) {
  return (Math.imul(seed, 1103515245) + 12345) >>> 0;
}

// Mode 1 raw sectors with semi-compressible payloads.
function buildCdImage() {
  const image = new Uint8Array(CD_SECTOR_BYTES * CD_SECTORS);
  let seed = 0x2545f491;
  for (let sector = 0; sector < CD_SECTORS; sector += 1) {
    const base = sector * CD_SECTOR_BYTES;
    image.fill(0xff, base + 1, base + 11);
    image.set([Math.floor(sector / 4500), (Math.floor(sector / 75) % 60) + 2, sector % 75, 1], base + 12);
    for (let offset = 16; offset < 16 + 2048; offset += 1) {
      seed = nextSeed(seed);
      image[base + offset] = (seed >>> 24) & (offset % 64 < 48 ? 0x0f : 0xff);
    }
  }
  return image;
}

// Semi-compressible bytes with no CD sync, partition table, or A/V header, so create infers raw media.
function buildRawImage() {
  const image = new Uint8Array(RAW_BYTES);
  let seed = 0x6c078965;
  for (let offset = 0; offset < image.length; offset += 1) {
    seed = nextSeed(seed);
    image[offset] = (seed >>> 24) & (offset % 64 < 48 ? 0x0f : 0xff);
  }
  return image;
}

it("single-output CHD extracts fit decode and checksum workers into the browser thread pool", async () => {
  await withTempFixture(async ({ dir, opfsHandle, worker }) => {
    const cuePath = joinGuestPath(dir, "disc.cue");
    const rawPath = joinGuestPath(dir, "data.raw");
    await writeGuestFile(opfsHandle, joinGuestPath(dir, "disc.bin"), buildCdImage());
    await writeGuestFile(
      opfsHandle,
      cuePath,
      new TextEncoder().encode('FILE "disc.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n'),
    );
    await writeGuestFile(opfsHandle, rawPath, buildRawImage());

    for (const [label, input] of [
      ["cd", cuePath],
      ["raw", rawPath],
    ]) {
      const chdPath = joinGuestPath(dir, `${label}.chd`);
      assertRunJsonSucceeded(
        await worker.runJson(
          createRomWeaverCommand("compress", {
            format: "chd",
            input: [input],
            level: "min",
            output: chdPath,
            threads: MAX_BROWSER_THREAD_POOL_SIZE,
          }),
        ),
        { command: "compress" },
      );
      const terminal = await extractWithinThreadPool(worker, {
        input: chdPath,
        label,
        output: joinGuestPath(dir, `${label}-out`),
      });
      expect(terminal.effective_threads, label).toBe(MAX_BROWSER_THREAD_POOL_SIZE);
    }
  });
});
