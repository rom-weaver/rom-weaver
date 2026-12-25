import { expect, it } from "vitest";
import { buildRepeatingPbp } from "./pbp-fixture.mjs";
import { extractWithinThreadPool, joinGuestPath, sha1Hex, withTempFixture, writeGuestFile } from "./test-helpers.mjs";

const CSO_BLOCK_BYTES = 2048;
// Each image holds 160 or 92 MiB, more tasks than threads, so nothing but the thread split limits
// the decoders.
const CSO_BLOCKS = (160 * 1024 * 1024) / CSO_BLOCK_BYTES;
const PBP_BLOCKS = 2560;

async function deflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A CSO whose every block is the same deflated bytes, so a large image has a small archive. */
async function buildRepeatingCso(block, blockCount) {
  const stored = await deflateRaw(block);
  const dataStart = 24 + (blockCount + 1) * 4;
  const cso = new Uint8Array(dataStart + blockCount * stored.length);
  const view = new DataView(cso.buffer);
  cso.set(new TextEncoder().encode("CISO"));
  view.setUint32(4, 24, true);
  view.setBigUint64(8, BigInt(blockCount * block.length), true);
  view.setUint32(16, block.length, true);
  cso[20] = 1;
  for (let index = 0; index <= blockCount; index += 1) {
    const offset = dataStart + index * stored.length;
    view.setUint32(24 + index * 4, offset, true);
    if (index < blockCount) cso.set(stored, offset);
  }
  return cso;
}

function repeatBytes(block, count) {
  const bytes = new Uint8Array(block.length * count);
  for (let index = 0; index < count; index += 1) bytes.set(block, index * block.length);
  return bytes;
}

async function expectExtractMatches({ dir, opfsHandle, worker }, name, archive, expected) {
  const input = joinGuestPath(dir, name);
  await writeGuestFile(opfsHandle, input, archive);
  const terminal = await extractWithinThreadPool(worker, { input, label: name, output: joinGuestPath(dir, "out") });
  const file = terminal.details.emitted_files.find((entry) => !entry.file_name.endsWith(".cue"));
  expect(file.checksums.sha1, name).toBe(await sha1Hex(expected));
}

it("CSO extract fits decode and checksum workers into the browser thread pool", async () => {
  const block = new Uint8Array(CSO_BLOCK_BYTES).fill(0x5a);
  const archive = await buildRepeatingCso(block, CSO_BLOCKS);
  await withTempFixture((fixture) =>
    expectExtractMatches(fixture, "disc.cso", archive, repeatBytes(block, CSO_BLOCKS)),
  );
}, 120_000);

it("PBP extract fits decode and checksum workers into the browser thread pool", async () => {
  const { disc, pbp } = buildRepeatingPbp("SLUS00001", PBP_BLOCKS);
  await withTempFixture((fixture) => expectExtractMatches(fixture, "disc.pbp", pbp, disc));
}, 120_000);
