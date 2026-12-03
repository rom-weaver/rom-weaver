import fs from "node:fs";
import path from "node:path";
import { brotliCompressBuffer } from "../../../../scripts/wasm/brotli-compress.mjs";

// What the offline install weighs a file by: the bytes the browser downloads,
// not the bytes it stores. The production host (Cloudflare Pages) serves a
// file's `.br` sidecar as-is, compresses text-like types on the fly, and sends
// everything else (ROMs, emulator cores, zips, png, woff2) raw.
//
// Types the host compresses on the fly. Every extension the offline install
// fetches that is not already compressed belongs here. Extensionless files
// (NOTICE, LICENSE) are served as text by `_headers` (headers.mjs).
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
// A CDN compresses per request, so it runs a fast level rather than the q11 of
// the build's sidecars. Quality 5 is in the range Cloudflare uses.
const ON_THE_FLY_QUALITY = 5;

const isCompressedOnTheFly = (filePath) => {
  const extension = path.extname(filePath).toLowerCase();
  return extension === "" || ON_THE_FLY_EXTENSIONS.has(extension);
};

const memo = new Map();

/**
 * Bytes a client downloads for `filePath` in production: the `.br` sidecar's
 * size, else the on-the-fly brotli size for compressible types, else the raw
 * size. Never above the raw size. The sidecar MUST already be written.
 */
export const expectedTransferBytes = (filePath) => {
  const rawSize = fs.statSync(filePath).size;
  const sidecar = `${filePath}.br`;
  if (fs.existsSync(sidecar)) return Math.min(rawSize, fs.statSync(sidecar).size);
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
