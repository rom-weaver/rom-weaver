import fs from "node:fs";
import { createRequire } from "node:module";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import avifEncode, { init as initAvif } from "@jsquash/avif/encode.js";
import { decodeRgba } from "./optimize-png.mjs";

const encodePng = async ({ png, quality }) => {
  const wasmPath = createRequire(import.meta.url).resolve("@jsquash/avif/codec/enc/avif_enc.wasm");
  await initAvif(await WebAssembly.compile(fs.readFileSync(wasmPath)));
  return avifEncode(decodeRgba(Buffer.from(png)), { quality });
};

/**
 * Encodes an 8-bit PNG as AVIF on a worker thread. The encoder is synchronous and can run for
 * many seconds, freezing the browsers its thread drives.
 */
export const encodeAvifInWorker = (png, { quality }) =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { png, quality } });
    worker.once("message", (avif) => resolve(Buffer.from(avif)));
    worker.once("error", reject);
    // Without this, a worker that exits with no message or error would hang the promise.
    worker.once("exit", (code) => reject(new Error(`AVIF encoder worker exited with code ${code} and no image`)));
  });

// Runs only in the worker that encodeAvifInWorker starts.
if (!isMainThread) parentPort.postMessage(await encodePng(workerData));
