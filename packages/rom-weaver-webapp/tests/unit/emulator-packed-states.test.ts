import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isPackedState,
  PACK_FROM_BYTES,
  packState,
  unpackState,
} from "../../src/storage/browser/emulator-packed-states.ts";
import type { ZstdRequest, ZstdResponse } from "../../src/wasm/workers/browser-zstd-worker.ts";

const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
const packedBytes = (length: number) => {
  const bytes = new Uint8Array(length);
  bytes.set(ZSTD_MAGIC);
  return bytes;
};

/** What the next workers answer. The codec itself runs in tests/browser/emulator-packed-states.browser.test.js. */
let answer: (request: ZstdRequest) => Partial<Extract<ZstdResponse, { kind: "done" }>>;
let unavailable = false;
const requests: ZstdRequest[] = [];
const workers: FakeWorker[] = [];

class FakeWorker {
  onmessage?: (event: { data: ZstdResponse }) => void;
  onerror?: (event: { message: string }) => void;
  terminated = false;

  constructor() {
    workers.push(this);
    queueMicrotask(() =>
      this.onmessage?.({ data: unavailable ? { error: "HTTP 404", kind: "unavailable" } : { kind: "ready" } }),
    );
  }

  postMessage(message: ZstdRequest, transfer: Transferable[]) {
    // As in a browser, the sender loses what it transfers.
    const request = structuredClone(message, { transfer });
    requests.push(request);
    queueMicrotask(() => this.onmessage?.({ data: { bytes: request.bytes, kind: "done", ...answer(request) } }));
  }

  terminate() {
    this.terminated = true;
  }
}

beforeEach(() => {
  unavailable = false;
  answer = () => ({ result: packedBytes(1000) });
  vi.stubGlobal("Worker", FakeWorker);
});

afterEach(() => {
  expect(workers.every(({ terminated }) => terminated)).toBe(true);
  requests.length = 0;
  workers.length = 0;
  vi.unstubAllGlobals();
});

describe("packing a save state", () => {
  it("packs a state from the limit up, and ends its worker", async () => {
    const packed = await packState(new Uint8Array(PACK_FROM_BYTES));
    expect(packed.length).toBe(1000);
    expect(isPackedState(packed)).toBe(true);
    expect(requests).toMatchObject([{ kind: "pack", level: 3 }]);
    expect(workers).toHaveLength(1);
  });

  it("leaves a smaller state and a packed one as they are", async () => {
    const small = new Uint8Array(PACK_FROM_BYTES - 1);
    const packed = packedBytes(PACK_FROM_BYTES);
    expect(await packState(small)).toBe(small);
    expect(await packState(packed)).toBe(packed);
    expect(workers).toHaveLength(0);
  });

  it("keeps the state when packing saves too little", async () => {
    answer = ({ bytes }) => ({ result: packedBytes(Math.ceil(bytes.length * 0.9)) });
    const state = new Uint8Array(PACK_FROM_BYTES).fill(7);
    const kept = await packState(state);
    expect(kept.length).toBe(PACK_FROM_BYTES);
    expect(kept[PACK_FROM_BYTES - 1]).toBe(7);
  });

  it("keeps the state when the codec fails", async () => {
    answer = () => ({ error: "no memory" });
    const kept = await packState(new Uint8Array(PACK_FROM_BYTES).fill(7));
    expect(kept.length).toBe(PACK_FROM_BYTES);
    expect(kept[0]).toBe(7);
  });

  it("does not hand over the state when the codec cannot load", async () => {
    unavailable = true;
    const state = new Uint8Array(PACK_FROM_BYTES).fill(7);
    expect(await packState(state)).toBe(state);
    expect(state.length).toBe(PACK_FROM_BYTES);
    expect(requests).toHaveLength(0);
  });

  it("does not take memory that the state shares", async () => {
    const shared = new Uint8Array(PACK_FROM_BYTES + 8).fill(7);
    await packState(shared.subarray(8));
    expect(shared.length).toBe(PACK_FROM_BYTES + 8);
    expect(requests[0]?.bytes.length).toBe(PACK_FROM_BYTES);
  });
});

describe("unpacking a save state", () => {
  it("gives back a state that is not packed as it is", async () => {
    const state = new Uint8Array(PACK_FROM_BYTES);
    expect(await unpackState(state)).toBe(state);
    expect(workers).toHaveLength(0);
  });

  it("unpacks without taking the stored bytes", async () => {
    answer = () => ({ result: new Uint8Array(5) });
    const packed = packedBytes(100);
    expect((await unpackState(packed)).length).toBe(5);
    expect(packed.length).toBe(100);
    expect(requests).toMatchObject([{ kind: "unpack" }]);
  });

  it("rejects a packed state that cannot be read", async () => {
    answer = () => ({ error: "damaged" });
    await expect(unpackState(packedBytes(100))).rejects.toThrow("could not be unpacked. damaged");
  });
});
