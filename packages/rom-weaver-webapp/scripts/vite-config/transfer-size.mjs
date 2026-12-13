import fs from "node:fs";
import path from "node:path";
import { brotliCompressBuffer } from "../../../../scripts/wasm/brotli-compress.mjs";

// The install weighs each file by its download size, not its stored size.
// Cloudflare compresses compressible content types on the fly and sends the rest raw.
//
// Every extension the offline install fetches that is not already compressed MUST be listed here.
// Extensionless files (NOTICE, LICENSE) count as text; `_headers` types them (headers.mjs).
const ON_THE_FLY_EXTENSIONS = new Set([
  ".css",
  ".html",
  ".ico",
  ".js",
  ".json",
  ".md",
  ".mjs",
  ".svg",
  ".txt",
  ".wasm",
  ".xml",
]);
// The host compresses per request at brotli quality 5, not the Docker sidecars' quality 11.
const ON_THE_FLY_QUALITY = 5;

const isCompressedOnTheFly = (filePath) => {
  const extension = path.extname(filePath).toLowerCase();
  return extension === "" || ON_THE_FLY_EXTENSIONS.has(extension);
};

const memo = new Map();

/** Bytes a client downloads for `filePath` in production, never above the raw size. */
export const expectedTransferBytes = (filePath) => {
  const rawSize = fs.statSync(filePath).size;
  if (!isCompressedOnTheFly(filePath) || rawSize === 0) return rawSize;
  const { mtimeMs } = fs.statSync(filePath);
  const key = `${filePath}:${rawSize}:${mtimeMs}`;
  let compressed = memo.get(key);
  if (compressed === undefined) {
    compressed = brotliCompressBuffer(fs.readFileSync(filePath), {
      parameterProfile: "default",
      quality: ON_THE_FLY_QUALITY,
    }).byteLength;
    memo.set(key, compressed);
  }
  return Math.min(rawSize, compressed);
};
