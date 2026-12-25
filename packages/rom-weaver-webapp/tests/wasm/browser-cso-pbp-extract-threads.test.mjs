import { expect, it } from "vitest";
import { createRomWeaverCommand } from "../../src/wasm/rom-weaver-command.ts";
import { buildRepeatingPbp } from "./pbp-fixture.mjs";
import { assertRunJsonSucceeded, joinGuestPath, withTempFixture, writeGuestFile } from "./test-helpers.mjs";

// 20 requested threads size the browser WASI pool to its 20-worker cap
// (`MAX_BROWSER_THREAD_POOL_SIZE`), so 20 decoders beside the checksum workers overflow it.
const THREADS = 20;
const POOL_SIZE = 20;
const CSO_BLOCK_BYTES = 2048;
// Each image holds 160 or 92 MiB, more tasks than threads, so nothing but the thread split limits
// the decoders. The decoded tasks also outgrow the initial heap, which makes a decoder that grows it
// beside its siblings trap and hang the run.
const CSO_BLOCKS = (160 * 1024 * 1024) / CSO_BLOCK_BYTES;
const PBP_BLOCKS = 2560;
const SPAWN_REQUEST_TRACE = /thread spawn requested/;
const SATURATED_POOL_TRACE = /thread spawn (waiting for idle pooled worker|no idle pooled worker)/;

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

async function sha1Hex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function extractWithinThreadPool({ dir, opfsHandle, worker }, name, archive, expected) {
  const source = joinGuestPath(dir, name);
  const outDir = joinGuestPath(dir, "out");
  await writeGuestFile(opfsHandle, source, archive);
  let spawnRequests = 0;
  const saturationTraces = [];
  const result = await worker.runJson(
    createRomWeaverCommand("extract", {
      checksum: ["crc32", "md5", "sha1"],
      input: source,
      output: outDir,
      threads: THREADS,
    }),
    {
      onTraceNonJsonLine: (line) => {
        const text = String(line);
        if (SPAWN_REQUEST_TRACE.test(text)) spawnRequests += 1;
        if (SATURATED_POOL_TRACE.test(text)) saturationTraces.push(text);
      },
    },
  );
  const terminal = assertRunJsonSucceeded(result, { command: "extract" });
  const file = terminal.details.emitted_files.find((entry) => !entry.file_name.endsWith(".cue"));
  expect(file.checksums.sha1, name).toBe(await sha1Hex(expected));
  // One decode wave and one set of checksum workers run, so the spawn count is the most pool
  // workers the extract can hold at once. The lower bound shows that a threaded wave ran at all.
  expect(spawnRequests, name).toBeGreaterThan(THREADS / 2);
  expect(spawnRequests, name).toBeLessThanOrEqual(POOL_SIZE);
  expect(saturationTraces, name).toEqual([]);
}

it("CSO extract fits decode and checksum workers into the browser thread pool", async () => {
  const block = new Uint8Array(CSO_BLOCK_BYTES).fill(0x5a);
  const archive = await buildRepeatingCso(block, CSO_BLOCKS);
  await withTempFixture((fixture) =>
    extractWithinThreadPool(fixture, "disc.cso", archive, repeatBytes(block, CSO_BLOCKS)),
  );
}, 120_000);

it("PBP extract fits decode and checksum workers into the browser thread pool", async () => {
  const { disc, pbp } = buildRepeatingPbp("SLUS00001", PBP_BLOCKS);
  await withTempFixture((fixture) => extractWithinThreadPool(fixture, "disc.pbp", pbp, disc));
}, 120_000);
