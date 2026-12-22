import assert from "node:assert/strict";
import { test } from "node:test";
import zlib from "node:zlib";
import { encodeAvifInWorker } from "./encode-avif.mjs";
import { encodeChunk, SIGNATURE } from "./optimize-png.mjs";

const patternedPng = (size) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2], 8);
  const rowBytes = 1 + size * 3;
  // Each row starts with filter type 0; the rest is arbitrary detail that takes time to encode.
  const scanlines = Buffer.from({ length: size * rowBytes }, (_, index) =>
    index % rowBytes === 0 ? 0 : (index * index * 31) >>> 7,
  );
  return Buffer.concat([
    SIGNATURE,
    encodeChunk("IHDR", header),
    encodeChunk("IDAT", zlib.deflateSync(scanlines)),
    encodeChunk("IEND", Buffer.alloc(0)),
  ]);
};

test("encodes a PNG as AVIF without freezing the calling thread", async () => {
  const png = patternedPng(1024);
  const startedAt = performance.now();
  let lastTickAt = startedAt;
  let longestFreezeMs = 0;
  const recordTick = () => {
    const now = performance.now();
    longestFreezeMs = Math.max(longestFreezeMs, now - lastTickAt);
    lastTickAt = now;
  };
  const ticker = setInterval(recordTick, 5);
  const avif = await encodeAvifInWorker(png, { quality: 80 }).finally(() => clearInterval(ticker));
  recordTick();
  const encodeMs = performance.now() - startedAt;
  assert.equal(avif.subarray(4, 12).toString("latin1"), "ftypavif");
  assert.ok(longestFreezeMs < encodeMs / 2, `froze for ${longestFreezeMs}ms of a ${encodeMs}ms encode`);
});

test("rejects with the encoder's error instead of hanging", async () => {
  await assert.rejects(encodeAvifInWorker(Buffer.from("not a png"), { quality: 80 }), /unsupported PNG/);
});
