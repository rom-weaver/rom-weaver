import { PACK_FROM_BYTES } from "../../src/storage/browser/emulator-packed-states.ts";
import type { ZstdRequest, ZstdResponse } from "../../src/wasm/workers/browser-zstd-worker.ts";

/** What the stand-in codec did and does next. The codec itself runs in the browser tests. */
const codec = {
  crashes: false,
  held: undefined as Array<() => void> | undefined,
  jobs: [] as ZstdRequest["kind"][],
  mostRunning: 0,
  originals: [] as Uint8Array[],
  running: 0,
  shrinks: true,
};

const resetCodec = () =>
  Object.assign(codec, {
    crashes: false,
    held: undefined,
    jobs: [],
    mostRunning: 0,
    originals: [],
    running: 0,
    shrinks: true,
  });

class FakeZstdWorker {
  onmessage?: (event: { data: ZstdResponse }) => void;
  onerror?: (event: { message: string }) => void;
  isRunning = false;

  constructor() {
    queueMicrotask(() => this.onmessage?.({ data: { kind: "ready" } }));
  }

  postMessage(message: ZstdRequest, transfer: Transferable[]) {
    const request = structuredClone(message, { transfer });
    codec.jobs.push(request.kind);
    this.isRunning = true;
    codec.running += 1;
    codec.mostRunning = Math.max(codec.mostRunning, codec.running);
    const answer = () => {
      if (codec.crashes) return this.onerror?.({ message: "out of memory" });
      return this.onmessage?.({ data: { bytes: request.bytes, kind: "done", result: this.result(request) } });
    };
    if (codec.held) codec.held.push(answer);
    else setTimeout(answer, 5);
  }

  /** A packed state is the magic bytes and the number of its original. */
  result({ bytes, kind }: ZstdRequest): Uint8Array<ArrayBuffer> {
    if (kind === "unpack") return new Uint8Array(codec.originals[bytes[4] ?? 0] as Uint8Array);
    if (!codec.shrinks) return new Uint8Array(bytes);
    codec.originals.push(new Uint8Array(bytes));
    return new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, codec.originals.length - 1]);
  }

  terminate() {
    if (this.isRunning) codec.running -= 1;
    this.isRunning = false;
  }
}

const largeState = (mark: number) => new Uint8Array(PACK_FROM_BYTES).fill(mark);

export { codec, FakeZstdWorker, largeState, resetCodec };
