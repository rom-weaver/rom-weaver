import assert from "node:assert/strict";
import { test } from "node:test";
import zlib from "node:zlib";
import { encodeAvifInWorker } from "./encode-avif.mjs";
import { SIGNATURE } from "./optimize-png.mjs";

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const frame = Buffer.alloc(body.length + 8);
  frame.writeUInt32BE(data.length, 0);
  body.copy(frame, 4);
  frame.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return frame;
};

const blackPng = (size) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2], 8);
  const scanlines = Buffer.alloc(size * (1 + size * 3));
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(scanlines)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

test("encodes a PNG as AVIF", async () => {
  const avif = await encodeAvifInWorker(blackPng(16), { quality: 80 });
  assert.equal(avif.subarray(4, 12).toString("latin1"), "ftypavif");
});

test("rejects with the encoder's error instead of hanging", async () => {
  await assert.rejects(encodeAvifInWorker(Buffer.from("not a png"), { quality: 80 }), /unsupported PNG/);
});
