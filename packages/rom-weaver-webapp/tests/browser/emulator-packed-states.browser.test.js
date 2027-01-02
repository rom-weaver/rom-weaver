import { expect, test } from "vitest";
import {
  isPackedState,
  PACK_FROM_BYTES,
  packState,
  unpackState,
} from "../../src/storage/browser/emulator-packed-states.ts";
import zstdWasmUrl from "../../src/wasm/rom-weaver-zstd.wasm?url";
import { createZstdCodec } from "../../src/wasm/zstd-codec.ts";

// The real codec in its real worker. tests/browser/emulator-packed-slots.browser.test.js packs the states of real cores.

const noise = (length) => {
  const bytes = new Uint8Array(length);
  for (let at = 0; at < length; at += 65_536) crypto.getRandomValues(bytes.subarray(at, at + 65_536));
  return bytes;
};

/** Repeats itself, with noise in between, so that the packed state is larger than one part of the codec's memory. */
const makeState = (length) => {
  const state = new Uint8Array(length);
  for (let at = 0; at + 65_536 <= length; at += 262_144) state.set(noise(65_536), at);
  state.set([1, 2, 3], length - 3);
  return state;
};

const digest = async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).join();

test.each([PACK_FROM_BYTES, PACK_FROM_BYTES + 1, PACK_FROM_BYTES * 2 + 12_345])(
  "a state of %i bytes comes back the same",
  async (length) => {
    const state = makeState(length);
    const before = await digest(state);
    const packed = await packState(state);
    expect(isPackedState(packed)).toBe(true);
    expect(packed.length).toBeGreaterThan(1024 * 1024);
    expect(packed.length).toBeLessThan(length / 2);
    const unpacked = await unpackState(packed);
    expect(unpacked.length).toBe(length);
    expect(await digest(unpacked)).toBe(before);
  },
);

const MIB = 1024 * 1024;

// The codec works in parts of 1 MiB, so these sizes end a part, or leave one byte for the next.
test("sizes around the codec's parts come back the same", async () => {
  const codec = createZstdCodec(await WebAssembly.compile(await (await fetch(zstdWasmUrl)).arrayBuffer()));
  for (const length of [1, MIB - 1, MIB, MIB + 1, 2 * MIB, 2 * MIB + 1]) {
    for (const bytes of [new Uint8Array(length).fill(7), noise(length)]) {
      const unpacked = codec.unpack(codec.pack(bytes, 3));
      expect(unpacked.length).toBe(length);
      expect(await digest(unpacked)).toBe(await digest(bytes));
    }
  }
});

test("a state that does not shrink stays as it is", async () => {
  const state = noise(PACK_FROM_BYTES);
  const before = await digest(state);
  const kept = await packState(state);
  expect(isPackedState(kept)).toBe(false);
  expect(await digest(kept)).toBe(before);
});

test("a damaged or shortened state is refused", async () => {
  const packed = await packState(makeState(PACK_FROM_BYTES));
  await expect(unpackState(packed.subarray(0, packed.length - 1000))).rejects.toThrow("could not be unpacked");
  packed[packed.length >> 1] ^= 0xff;
  await expect(unpackState(packed)).rejects.toThrow("could not be unpacked");
});
