import fs from "node:fs";
import path from "node:path";
import { brotliCompressBuffer } from "../../../../scripts/wasm/brotli-compress.mjs";
import { WASM_MODULES } from "../../../../scripts/wasm/wasm-modules.mjs";

// The install weighs each file by its download size, not its stored size.
// Cloudflare serves each wasm module's `.br` sidecar as-is. It compresses other compressible
// content types on the fly and sends the rest raw.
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

/** Bytes a client downloads for text that the host compresses on the fly, never above the raw size. */
export const expectedTextTransferBytes = (bytes) =>
  Math.min(
    bytes.length,
    brotliCompressBuffer(bytes, { parameterProfile: "default", quality: ON_THE_FLY_QUALITY }).byteLength,
  );

const memo = new Map();

/** Whether `filePath` names the hashed asset of a wasm module that the build emits. */
export const isWasmModule = (filePath) => {
  const asset = path.basename(filePath);
  return WASM_MODULES.some((name) => {
    const prefix = `${path.basename(name, ".wasm")}-`;
    return asset.startsWith(prefix) && /^[\w-]+\.wasm$/u.test(asset.slice(prefix.length));
  });
};

/** Bytes a client downloads for `filePath` in production, never above the raw size. A wasm module's `.br` sidecar MUST already be written. */
export const expectedTransferBytes = (filePath) => {
  const rawSize = fs.statSync(filePath).size;
  const sidecar = `${filePath}.br`;
  if (isWasmModule(filePath) && fs.existsSync(sidecar)) return Math.min(rawSize, fs.statSync(sidecar).size);
  if (!isCompressedOnTheFly(filePath) || rawSize === 0) return rawSize;
  const { mtimeMs } = fs.statSync(filePath);
  const key = `${filePath}:${rawSize}:${mtimeMs}`;
  let compressed = memo.get(key);
  if (compressed === undefined) {
    compressed = expectedTextTransferBytes(fs.readFileSync(filePath));
    memo.set(key, compressed);
  }
  return compressed;
};
