import { expect, it } from "vitest";
import { createRomWeaverCommand } from "../../src/wasm/rom-weaver-command.ts";
import {
  assertRunJsonSucceeded,
  joinGuestPath,
  readGuestFile,
  sha1Hex,
  withTempFixture,
  writeGuestFile,
} from "./test-helpers.mjs";

const SECTOR_BYTES = 2048;
const SECTORS = 512;
// The data SHA-1 in a version 5 CHD header.
const CHD_V5_RAW_SHA1_OFFSET = 64;

/** A disc image with compressible and incompressible sectors, so both block kinds are written. */
function buildIso() {
  const iso = new Uint8Array(SECTOR_BYTES * SECTORS);
  let state = 0x9e3779b9;
  for (let sector = 0; sector < SECTORS; sector += 1) {
    const start = sector * SECTOR_BYTES;
    if (sector % 2 === 0) {
      iso.fill(sector & 0xff, start, start + SECTOR_BYTES);
      continue;
    }
    for (let offset = 0; offset < SECTOR_BYTES; offset += 1) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      iso[start + offset] = state >>> 24;
    }
  }
  return iso;
}

async function createContainer(worker, { format, input, output }) {
  const result = await worker.runJson(createRomWeaverCommand("compress", { format, input: [input], output }));
  assertRunJsonSucceeded(result, { command: "compress" });
}

it.each(["cso", "zso"])(
  "creates a %s that extracts back to the original ISO bytes",
  async (format) => {
    const iso = buildIso();
    await withTempFixture(async ({ dir, opfsHandle, worker }) => {
      const input = joinGuestPath(dir, "disc.iso");
      const output = joinGuestPath(dir, `disc.${format}`);
      await writeGuestFile(opfsHandle, input, iso);
      await createContainer(worker, { format, input, output });
      expect((await readGuestFile(opfsHandle, output)).length).toBeLessThan(iso.length);

      const extracted = await worker.runJson(
        createRomWeaverCommand("extract", { checksum: ["sha1"], input: output, output: joinGuestPath(dir, "out") }),
      );
      const terminal = assertRunJsonSucceeded(extracted, { command: "extract" });
      expect(terminal.details.emitted_files[0].checksums.sha1).toBe(await sha1Hex(iso));
    });
  },
  120_000,
);

it("verify passes an intact CHD and reports a damaged one", async () => {
  await withTempFixture(async ({ dir, opfsHandle, worker }) => {
    const input = joinGuestPath(dir, "disc.iso");
    const chd = joinGuestPath(dir, "disc.chd");
    await writeGuestFile(opfsHandle, input, buildIso());
    await createContainer(worker, { format: "chd", input, output: chd });

    const intact = await worker.runJson(createRomWeaverCommand("verify", { input: chd }));
    const terminal = assertRunJsonSucceeded(intact, { command: "verify" });
    expect(terminal.details.chd.sha1_verified).toBe(true);

    const bytes = await readGuestFile(opfsHandle, chd);
    bytes[CHD_V5_RAW_SHA1_OFFSET] ^= 0xff;
    const damaged = joinGuestPath(dir, "damaged.chd");
    await writeGuestFile(opfsHandle, damaged, bytes);
    const failed = await worker.runJson(createRomWeaverCommand("verify", { input: damaged }));
    expect(failed.ok).toBe(false);
    expect(failed.events.at(-1).label).toContain("data sha1");
  });
}, 120_000);
