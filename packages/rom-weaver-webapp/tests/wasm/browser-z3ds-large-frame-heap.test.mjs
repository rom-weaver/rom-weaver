import { expect, it } from "vitest";
import { createRomWeaverCommand } from "../../src/wasm/rom-weaver-command.ts";
import { assertRunJsonSucceeded, joinGuestPath, withTempFixture, writeGuestFile } from "./test-helpers.mjs";

const BLOCK_BYTES = 128 * 1024;
const FRAME_BYTES = 32 * 1024 * 1024;
const FRAME_COUNT = 24;
const THREADS = 20;
// SHA-1 of the image from `sha1sum`: zeros with "NCSD" at 0x100.
const IMAGE_SHA1 = "6bc92ee9de1a7313ded8c65b218b5d533921e744";
const WORKERS_JOINED_TRACE = /workers joined.*heap_pages_before=Some\((\d+)\) heap_pages_after=Some\((\d+)\)/;

/** https://github.com/facebook/zstd/blob/dev/doc/zstd_compression_format.md */
function buildZeroFrame(firstBlock) {
  const RAW_BLOCK = 0;
  const RLE_BLOCK = 1;
  const HEADER_BYTES = 10;
  const blockCount = FRAME_BYTES / BLOCK_BYTES;
  const rleBlocks = firstBlock ? blockCount - 1 : blockCount;
  const frame = new Uint8Array(HEADER_BYTES + (firstBlock ? 3 + BLOCK_BYTES : 0) + rleBlocks * 4);
  const view = new DataView(frame.buffer);
  view.setUint32(0, 0xfd2fb528, true);
  frame[4] = 0x80; // A 4-byte content size follows the window descriptor.
  frame[5] = 13 << 3; // An 8 MiB window: 2 ** (10 + 13).
  view.setUint32(6, FRAME_BYTES, true);
  let offset = HEADER_BYTES;
  const writeBlockHeader = (type, last) => {
    const header = (BLOCK_BYTES << 3) | (type << 1) | (last ? 1 : 0);
    frame.set([header & 0xff, (header >>> 8) & 0xff, (header >>> 16) & 0xff], offset);
    offset += 3;
  };
  if (firstBlock) {
    writeBlockHeader(RAW_BLOCK, false);
    frame.set(firstBlock, offset);
    offset += BLOCK_BYTES;
  }
  for (let index = 0; index < rleBlocks; index += 1) {
    writeBlockHeader(RLE_BLOCK, index === rleBlocks - 1);
    offset += 1;
  }
  return frame;
}

/** https://github.com/facebook/zstd/blob/dev/contrib/seekable_format/zstd_seekable_compression_format.md */
function buildSeekTable(frames) {
  const ENTRY_BYTES = 8;
  const FOOTER_BYTES = 9;
  const table = new Uint8Array(8 + frames.length * ENTRY_BYTES + FOOTER_BYTES);
  const view = new DataView(table.buffer);
  view.setUint32(0, 0x184d2a5e, true);
  view.setUint32(4, table.length - 8, true);
  frames.forEach((frame, index) => {
    view.setUint32(8 + index * ENTRY_BYTES, frame.length, true);
    view.setUint32(12 + index * ENTRY_BYTES, FRAME_BYTES, true);
  });
  view.setUint32(table.length - FOOTER_BYTES, frames.length, true);
  view.setUint32(table.length - 4, 0x8f92eab1, true);
  return table;
}

async function buildLargeFrameZ3ds() {
  const HEADER_BYTES = 0x20;
  const magic = new TextEncoder().encode("NCSD");
  const firstBlock = new Uint8Array(BLOCK_BYTES);
  firstBlock.set(magic, 0x100);
  const zeroFrame = buildZeroFrame(null);
  const frames = [buildZeroFrame(firstBlock), ...Array.from({ length: FRAME_COUNT - 1 }, () => zeroFrame)];
  const payload = await new Blob([...frames, buildSeekTable(frames)]).arrayBuffer();
  const archive = new Uint8Array(HEADER_BYTES + payload.byteLength);
  const view = new DataView(archive.buffer);
  archive.set(new TextEncoder().encode("Z3DS"));
  archive.set(magic, 4);
  view.setUint16(8, 1, true);
  view.setUint16(10, HEADER_BYTES, true);
  view.setBigUint64(16, BigInt(payload.byteLength), true);
  view.setBigUint64(24, BigInt(FRAME_COUNT * FRAME_BYTES), true);
  archive.set(new Uint8Array(payload), HEADER_BYTES);
  return archive;
}

// V8 can trap a worker when the heap grows beside it, and the extract then never finishes.
it("z3ds extract of 32 MiB frames does not grow the heap beside running workers", async () => {
  await withTempFixture(async ({ dir, opfsHandle, worker }) => {
    const input = joinGuestPath(dir, "image.z3ds");
    await writeGuestFile(opfsHandle, input, await buildLargeFrameZ3ds());
    const heapGrowth = [];
    const recordHeapGrowth = (line) => {
      const pages = WORKERS_JOINED_TRACE.exec(String(line));
      if (pages) heapGrowth.push(Number(pages[2]) - Number(pages[1]));
    };
    const extracted = await worker.runJson(
      {
        command: createRomWeaverCommand("extract", {
          checksum: ["crc32", "md5", "sha1"],
          input,
          output: joinGuestPath(dir, "out"),
          threads: THREADS,
        }),
        output: { json: true, log_level: "debug" },
      },
      { onNonJsonLine: recordHeapGrowth, onTraceNonJsonLine: recordHeapGrowth },
    );
    const terminal = assertRunJsonSucceeded(extracted, { command: "extract" });
    expect(terminal.details.emitted_files[0].checksums.sha1).toBe(IMAGE_SHA1);
    expect(heapGrowth).toEqual([0]);
  });
}, 180_000);
