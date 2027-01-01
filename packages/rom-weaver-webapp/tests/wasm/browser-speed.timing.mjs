import { expect, test } from "vitest";
import { server } from "vitest/browser";
import {
  assertRunJsonSucceeded,
  getGuestFileSize,
  joinGuestPath,
  withTempFixture,
  writeGuestGeneratedFile,
} from "./test-helpers.mjs";

// scripts/bench-browser-compare.mjs copies this file into the release's checkout too, so it MUST use only helpers
// that the release has.

const MIB = 1024 * 1024;
const SOURCE_BYTES = 32 * MIB;
const THREADS = ["--threads", "4"];
const TIMINGS_PATH = "node_modules/.cache/browser-speed.json";

const nextRandom = (state) => {
  let next = state ^ (state << 13);
  next ^= next >>> 17;
  return (next ^ (next << 5)) >>> 0;
};

/** Alternates 1 MiB of seeded random bytes with 1 MiB of a compressible ramp. */
const mixedFiller = (edit) => {
  let state = 0x5eed;
  return (chunk, offset) => {
    const random = (offset / MIB) % 2 === 0;
    for (let index = 0; index < chunk.length; index += 1) {
      state = random ? nextRandom(state) : state;
      chunk[index] = random ? state & 0xff : index % 251;
    }
    edit?.(chunk, offset);
  };
};

/** The header that makes the file a GameCube disc. */
const discHeader = (chunk, offset) => {
  if (offset !== 0) return;
  chunk.fill(0, 0, 0x440);
  chunk.set(new TextEncoder().encode("RWTEST"));
  chunk.set([0xc2, 0x33, 0x9f, 0x3d], 0x1c);
};

/** A 4 KiB change in every mebibyte. */
const patchedBlock = (chunk) => {
  for (let index = 17; index < 17 + 4096; index += 1) chunk[index] = (chunk[index] + 37) & 0xff;
};

test("times WASM commands", async () => {
  await withTempFixture(
    async ({ dir, opfsHandle, worker }) => {
      const path = (...parts) => joinGuestPath(dir, "speed", ...parts);
      const write = (name, edit) =>
        writeGuestGeneratedFile(opfsHandle, path(name), SOURCE_BYTES, mixedFiller(edit), { chunkSizeBytes: MIB });
      await write("disc.iso", discHeader);
      await write("raw.bin");
      await write("changed.bin", patchedBlock);

      const run = async (args) => {
        const startedAt = performance.now();
        const result = await worker.runJson([...args, ...THREADS]);
        const elapsed = performance.now() - startedAt;
        assertRunJsonSucceeded(result);
        return elapsed;
      };
      const timings = {};
      const time = async (name, runs, argsOf) => {
        timings[name] = [];
        for (let index = 0; index < runs; index += 1) timings[name].push(await run(argsOf(index)));
      };

      const compress = (input, format) => (index) => [
        "compress",
        "--input",
        path(input),
        "--format",
        format,
        "--output",
        path(`${index}.${format}`),
      ];
      const extract = (format) => (index) => [
        "extract",
        "--input",
        path(`0.${format}`),
        "--out-dir",
        path(`extracted-${format}-${index}`),
      ];
      for (const [input, format] of [
        ["disc.iso", "chd"],
        ["disc.iso", "rvz"],
        ["raw.bin", "zip"],
        ["raw.bin", "7z"],
      ]) {
        await time(`${format}-create`, 1, compress(input, format));
        await time(`${format}-extract`, 3, extract(format));
      }
      await time("checksum", 3, () => ["checksum", "--input", path("raw.bin"), "--algo", "sha1", "--no-extract"]);
      for (const format of ["xdelta", "bps"]) {
        const patch = path(`change.${format}`);
        const sources = ["--original", path("raw.bin"), "--modified", path("changed.bin")];
        await run(["patch", "create", ...sources, "--format", format, "--output", patch]);
        await time(`patch-apply-${format}`, 3, (index) => {
          const output = path(`patched-${format}-${index}.bin`);
          return ["patch", "apply", "--input", path("raw.bin"), "--patch", patch, "--output", output, "--no-compress"];
        });
        expect(await getGuestFileSize(opfsHandle, path(`patched-${format}-0.bin`))).toBe(SOURCE_BYTES);
      }
      await server.commands.writeFile(TIMINGS_PATH, JSON.stringify(timings));
    },
    { initOptions: { defaultThreads: 4 }, prefix: "rom-weaver-speed-" },
  );
});
