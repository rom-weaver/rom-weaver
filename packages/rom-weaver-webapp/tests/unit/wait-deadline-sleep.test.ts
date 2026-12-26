import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOpfsProxyChannel, type OpfsProxyChannel } from "../../src/wasm/browser-opfs-proxy-channel.ts";
import { OpfsProxyClient } from "../../src/wasm/browser-opfs-proxy-client.ts";
import {
  OPFS_PROXY_CONTROL_RESULT_INDEX,
  OPFS_PROXY_CONTROL_STATE_INDEX,
  OPFS_PROXY_STATE_DONE,
  OPFS_PROXY_STATE_IDLE,
  OPFS_PROXY_STATE_REQUESTED,
} from "../../src/wasm/browser-opfs-proxy-protocol.ts";
import {
  THREAD_SLOT_LENGTH,
  THREAD_SLOT_STATE_INDEX,
  THREAD_SLOT_STATE_REQUESTED,
  THREAD_SLOT_STATE_RUNNING,
  THREAD_SLOT_STATE_STARTING,
  waitForThreadStartAck,
} from "../../src/wasm/browser-wasi-thread-protocol.ts";

const SLEEP_MS = 5 * 60_000;

let now: number;
let awakeMs: number;
let channel: OpfsProxyChannel;
let client: OpfsProxyClient;

/** Runs each blocking wait on a fake clock. The hook changes shared state, or returns how long the device slept. */
const onWait = (hook: (wait: number) => number | void) => {
  let waits = 0;
  vi.spyOn(Atomics, "wait").mockImplementation(((
    control: Int32Array,
    index: number,
    value: number,
    timeout: number,
  ) => {
    waits += 1;
    const slept = hook(waits) ?? 0;
    now += timeout + slept;
    awakeMs += timeout;
    return Atomics.load(control, index) === value ? "timed-out" : "ok";
  }) as never);
};

const makeControl = (state: number) => {
  const control = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT * THREAD_SLOT_LENGTH));
  control[THREAD_SLOT_STATE_INDEX] = state;
  return control;
};

const setSlotStates = (state: number) => {
  for (const slot of channel.slots) Atomics.store(slot.control, OPFS_PROXY_CONTROL_STATE_INDEX, state);
};

beforeEach(() => {
  now = 1_000_000;
  awakeMs = 0;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  channel = createOpfsProxyChannel(1);
  client = new OpfsProxyClient(channel);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a device sleep during a blocking wait", () => {
  it("does not fail a storage request that is answered after the wake", () => {
    onWait((wait) => {
      if (wait === 1) return SLEEP_MS;
      if (wait < 5) return 0;
      const control = channel.slots[0]?.control as Int32Array;
      Atomics.store(control, OPFS_PROXY_CONTROL_RESULT_INDEX, 77);
      Atomics.store(control, OPFS_PROXY_CONTROL_STATE_INDEX, OPFS_PROXY_STATE_DONE);
    });
    expect(client.size(1)).toBe(77);
    expect(client.isPoisoned()).toBe(false);
  });

  it("does not fail a request that still waits for a free storage slot", () => {
    setSlotStates(OPFS_PROXY_STATE_REQUESTED);
    onWait((wait) => {
      if (wait === 1) return SLEEP_MS;
      if (wait === 3) setSlotStates(OPFS_PROXY_STATE_IDLE);
      if (wait === 4) setSlotStates(OPFS_PROXY_STATE_DONE);
    });
    expect(client.size(1)).toBe(0);
  });

  it("does not fail a thread that starts after the wake, even when its state changed during the sleep", () => {
    const control = makeControl(THREAD_SLOT_STATE_REQUESTED);
    onWait((wait) => {
      if (wait === 1) {
        control[THREAD_SLOT_STATE_INDEX] = THREAD_SLOT_STATE_STARTING;
        return SLEEP_MS;
      }
      if (wait === 3) control[THREAD_SLOT_STATE_INDEX] = THREAD_SLOT_STATE_RUNNING;
    });
    expect(waitForThreadStartAck(control, 44)).toBeNull();
  });
});

describe("a peer that never answers", () => {
  it.each([
    ["without a sleep", 0],
    ["after a sleep", SLEEP_MS],
  ])("still fails at the usual limits %s", (_label, slept) => {
    onWait((wait) => (wait === 2 ? slept : 0));
    expect(() => client.size(1)).toThrow("OPFS proxy request timed out");
    expect(client.isPoisoned()).toBe(true);
    expect(awakeMs).toBe(60_000);

    awakeMs = 0;
    onWait((wait) => (wait === 2 ? slept : 0));
    const error = waitForThreadStartAck(makeControl(THREAD_SLOT_STATE_STARTING), 44);
    expect(error?.message).toBe("wasi thread 44 start acknowledgement timed out");
    expect(awakeMs).toBe(8_000);
  });

  it("counts a late wake-up of under a second as ordinary waiting", () => {
    onWait(() => 900);
    expect(waitForThreadStartAck(makeControl(THREAD_SLOT_STATE_STARTING), 44)).toBeInstanceOf(Error);
    expect(awakeMs).toBe(800);
  });
});
