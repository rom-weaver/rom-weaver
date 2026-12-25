import { expect, it } from "vitest";
import { createRomWeaverCommand } from "../../src/wasm/rom-weaver-command.ts";
import {
  assertRunJsonSucceeded,
  joinGuestPath,
  readGuestFile,
  withTempFixture,
  writeGuestFile,
} from "./test-helpers.mjs";

const IMAGE_BYTES = 40 * 1024 * 1024;
// The browser pool holds 20 workers, so 20 decoders leave no worker for a checksum.
const THREADS = 20;
const RUN_TIMEOUT_MS = 60_000;

function buildImage() {
  const image = new Uint8Array(IMAGE_BYTES);
  for (let offset = 0; offset < image.length; offset += 1) image[offset] = (offset >>> 8) & 0xff;
  image.set([0x4e, 0x43, 0x53, 0x44], 0x100);
  return image;
}

async function sha1Hex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

it(
  "z3ds extract hashes at the largest browser thread count",
  async () => {
    await withTempFixture(async ({ dir, opfsHandle, worker }) => {
      const image = buildImage();
      const expectedSha1 = await sha1Hex(image);
      const source = joinGuestPath(dir, "image.3ds");
      const archive = joinGuestPath(dir, "image.z3ds");
      await writeGuestFile(opfsHandle, source, image);
      const created = await worker.runJson(
        createRomWeaverCommand("compress", { format: "z3ds", input: [source], output: archive, threads: 4 }),
      );
      assertRunJsonSucceeded(created, { command: "compress" });

      for (const checksum of [["sha1"], ["crc32", "md5", "sha1"]]) {
        const label = checksum.join(",");
        const output = joinGuestPath(dir, `out-${checksum.length}`);
        const extracted = await worker.runJson(
          createRomWeaverCommand("extract", { checksum, input: archive, output, threads: THREADS }),
        );
        const terminal = assertRunJsonSucceeded(extracted, { command: "extract" });
        const [file] = terminal.details.emitted_files;
        expect(file.checksums.sha1, label).toBe(expectedSha1);
        const written = await readGuestFile(opfsHandle, joinGuestPath(output, file.file_name));
        expect(await sha1Hex(written), label).toBe(expectedSha1);
      }
    });
  },
  2 * RUN_TIMEOUT_MS,
);
