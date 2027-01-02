import { createLogger } from "../../lib/logging.ts";
import type { ZstdRequest, ZstdResponse } from "../../wasm/workers/browser-zstd-worker.ts";
import zstdWorkerUrl from "../../wasm/workers/browser-zstd-worker.ts?worker&url";

const logger = createLogger("emulator-packed-states");

/** Smaller states take little room, and packing them would only slow down each save. */
const PACK_FROM_BYTES = 8 * 1024 * 1024;
/** Packing that saves less than this share is not worth its time. The 3DS core compresses its own states. */
const WORTH_PACKING = 0.9;
const LEVEL = 3;
/** The first bytes of a Zstandard frame. A libretro state starts with "RASTATE". */
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];

const isPackedState = (bytes: Uint8Array): boolean => ZSTD_MAGIC.every((byte, index) => bytes[index] === byte);

/**
 * Runs one job in a worker of its own, which keeps no memory afterwards. The worker takes the request's bytes only once it
 * has loaded, and its answer brings them back. A worker that fails while it holds them rejects.
 */
const runJob = (request: ZstdRequest) =>
  new Promise<Extract<ZstdResponse, { kind: "done" }>>((resolve, reject) => {
    const worker = new Worker(zstdWorkerUrl, { name: "rw-zstd", type: "module" });
    const end = (response: Extract<ZstdResponse, { kind: "done" }>) => {
      worker.terminate();
      resolve(response);
    };
    let isSent = false;
    const fail = (error: string) => {
      if (!isSent) return end({ bytes: request.bytes, error, kind: "done" });
      // The state left with the request, and `request.bytes` is empty now. Storing that would destroy the slot.
      worker.terminate();
      reject(new Error(`The Zstandard worker failed. ${error}`));
    };
    worker.onerror = (event) => fail(event.message || "The Zstandard worker did not start.");
    worker.onmessage = ({ data }: MessageEvent<ZstdResponse>) => {
      if (data.kind === "ready") {
        worker.postMessage(request, [request.bytes.buffer]);
        isSent = true;
      } else if (data.kind === "unavailable") fail(data.error);
      else end(data);
    };
  });

/** Bytes that own their whole buffer, so that a worker can take it. */
const ownBytes = (bytes: Uint8Array): Uint8Array<ArrayBuffer> =>
  bytes.buffer instanceof ArrayBuffer && bytes.byteLength === bytes.buffer.byteLength
    ? (bytes as Uint8Array<ArrayBuffer>)
    : new Uint8Array(bytes);

/**
 * A large save state, packed. Any other state, and one that is packed already, comes back as it is. The caller MUST NOT
 * use `state` afterwards, because the worker can have taken its memory. A second copy of 150 MB can end a phone's tab.
 */
const packState = async (state: Uint8Array): Promise<Uint8Array> => {
  const size = state.byteLength;
  if (size < PACK_FROM_BYTES || isPackedState(state) || typeof Worker !== "function") return state;
  const { bytes, result, error } = await runJob({ bytes: ownBytes(state), kind: "pack", level: LEVEL });
  // The browser may still store it as it is.
  if (!result) logger.warn("could not pack a save state", { message: error, size });
  return result && result.byteLength < size * WORTH_PACKING ? result : bytes;
};

/** The state as the core gave it. */
const unpackState = async (state: Uint8Array): Promise<Uint8Array> => {
  if (!isPackedState(state)) return state;
  const { result, error } = await runJob({ bytes: new Uint8Array(state), kind: "unpack" });
  if (!result) throw new Error(`The save state could not be unpacked. ${error}`);
  return result;
};

export { isPackedState, PACK_FROM_BYTES, packState, unpackState };
