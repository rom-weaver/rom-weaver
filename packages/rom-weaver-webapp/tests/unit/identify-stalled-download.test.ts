// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const worker = vi.hoisted(() =>
  vi.fn(async () => ({ checksumVariants: [], checksums: {}, matches: [], status: "ok" })),
);
vi.mock("../../src/platform/browser/workflow-runtime.ts", () => {
  const staged = { cleanup: async () => undefined, filePath: "/work/pack" };
  return { browserRuntime: { workerIo: { stageSource: async () => staged, stageSources: async () => [staged] } } };
});
vi.mock("../../src/lib/runtime/wasm-command-runtime.ts", () => ({
  invokeRomWeaverIdentifyHashWorker: worker,
  invokeRomWeaverIdentifyNameWorker: worker,
  invokeRomWeaverIdentifyTitlesWorker: worker,
}));

const PACK = "nintendo-game-boy-advance.pack";
const INDEX = {
  checksumRoutes: {
    file: "checksum-routes.bin",
    format: "rom-weaver-identify-checksum-router-v1",
    rawBytes: 3,
    sha256: "0",
  },
  format: "rom-weaver-identify-system-pack-v1",
  systems: [{ file: PACK, platform: "Nintendo Game Boy Advance", rawBytes: 3, slug: "nintendo-game-boy-advance" }],
  titleIndex: { file: "title-index.json", format: "rom-weaver-identify-title-index-v1", rawBytes: 3, sha256: "0" },
};
const CATALOG = { format: "rom-weaver-identify-catalog-v1", platforms: [] };

/** Answers every request but those for `stalled` files, which stay open until the test answers them. */
const stubNetwork = (...stalled: string[]) => {
  const requests: string[] = [];
  const waiting: { fail: () => void; answer: () => void }[] = [];
  let up = false;
  const respond = (file: string) => {
    if (file === "index") return Response.json(INDEX);
    return file === "catalog" ? Response.json(CATALOG) : new Response("abc");
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: URL) => {
      const name = input.pathname.split("/").pop()?.replace("identify-", "") || "";
      const { catalog, index } = __IDENTIFY_MANIFEST_FILES__;
      const file = input.pathname.endsWith(index) ? "index" : input.pathname.endsWith(catalog ?? "") ? "catalog" : name;
      requests.push(file);
      if (up || !stalled.includes(file)) return Promise.resolve(respond(file));
      return new Promise<Response>((resolve, reject) =>
        waiting.push({ answer: () => resolve(respond(file)), fail: () => reject(new TypeError("Failed to fetch")) }),
      );
    }),
  );
  return {
    answerStalled: (request = 0) => waiting[request]?.answer(),
    failStalled: (request = 0) => waiting[request]?.fail(),
    recover: () => {
      up = true;
    },
    sent: (name = stalled[0]) => requests.filter((file) => file === name).length,
  };
};

let api: typeof import("../../src/platform/browser/browser-api.ts");
const byName = (signal?: AbortSignal) => api.identifyName("nintendo-game-boy-advance", "zelda", { signal });
const byTitle = (signal?: AbortSignal) => api.identifyTitles("zelda", { signal });

/** Start `lookup`, cancel it after `ms`, and wait until it has ended. */
const cancelAfter = async (ms: number, lookup: (signal: AbortSignal) => Promise<unknown>, requested: () => void) => {
  const cancel = new AbortController();
  const cancelled = lookup(cancel.signal).catch((error: unknown) => error);
  await vi.waitFor(requested);
  vi.advanceTimersByTime(ms);
  cancel.abort();
  expect(await cancelled).toMatchObject({ code: "CANCELLED" });
};

beforeEach(async () => {
  vi.resetModules();
  api = await import("../../src/platform/browser/browser-api.ts");
  vi.useFakeTimers({ toFake: ["performance"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  ["index", byName],
  ["catalog", byName],
  [PACK, byName],
  ["title-index.json", byTitle],
  [
    "checksum-routes.bin",
    (signal?: AbortSignal) => api.identifyChecks({ checksums: { crc32: "c6fb1252" } }, { signal }),
  ],
] as const)("Cancel ends the wait for a stalled %s, and the next lookup requests it again", async (file, lookup) => {
  const network = stubNetwork(file);
  const cancel = new AbortController();
  const cancelled = lookup(cancel.signal).catch((error: unknown) => error);
  await vi.waitFor(() => expect(network.sent()).toBe(1));
  vi.advanceTimersByTime(5000);
  cancel.abort();
  network.recover();
  const retried = await lookup();
  expect(retried).toHaveProperty("status");
  expect(network.sent()).toBe(2);
  expect(await cancelled).toMatchObject({ code: "CANCELLED" });
});

it("a cancelled lookup keeps sharing a download that only just started", async () => {
  const network = stubNetwork(PACK);
  const cancel = new AbortController();
  const cancelled = byName(cancel.signal).catch((error: unknown) => error);
  await vi.waitFor(() => expect(network.sent()).toBe(1));
  vi.advanceTimersByTime(1000);
  cancel.abort();
  const retried = byName();
  network.answerStalled();
  expect(await retried).toMatchObject({ status: "ok" });
  expect(network.sent()).toBe(1);
  expect(await cancelled).toMatchObject({ code: "CANCELLED" });
});

it("a stalled download that fails later does not drop the one that replaced it", async () => {
  const network = stubNetwork(PACK);
  const cancel = new AbortController();
  const cancelled = byName(cancel.signal).catch((error: unknown) => error);
  await vi.waitFor(() => expect(network.sent()).toBe(1));
  vi.advanceTimersByTime(5000);
  cancel.abort();
  await cancelled;
  network.recover();
  await byName();
  network.failStalled();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await byName();
  expect(network.sent()).toBe(2);
});

it("a slow download still answers the lookups that follow a cancelled one", async () => {
  const network = stubNetwork(PACK);
  await cancelAfter(5500, byName, () => expect(network.sent()).toBe(1));
  await cancelAfter(5500, byName, () => expect(network.sent()).toBe(2));
  const last = byName();
  await vi.waitFor(() => expect(network.sent()).toBe(3));
  network.answerStalled();
  expect(await last).toMatchObject({ status: "ok" });
  // The answer is shared from here on, though the later requests never finished.
  expect(await byName()).toMatchObject({ status: "ok" });
  expect(network.sent()).toBe(3);
});

it("a retry that fails reports it while the first request is still stalled", async () => {
  const network = stubNetwork(PACK);
  await cancelAfter(5000, byName, () => expect(network.sent()).toBe(1));
  const retried = byName();
  await vi.waitFor(() => expect(network.sent()).toBe(2));
  network.failStalled(1);
  expect(await retried).toMatchObject({ status: "unavailable" });
});

it("a stalled catalog that fails does not answer for the request that replaced it", async () => {
  const network = stubNetwork("catalog");
  await cancelAfter(5000, byName, () => expect(network.sent()).toBe(1));
  const retried = byName();
  await vi.waitFor(() => expect(network.sent()).toBe(2));
  network.failStalled(0);
  await new Promise((resolve) => setTimeout(resolve, 0));
  network.answerStalled(1);
  expect(await retried).toMatchObject({ status: "ok" });
  await byName();
  expect(network.sent()).toBe(2);
});

it("a retry does not wait for a younger download that waits for the stalled one", async () => {
  const network = stubNetwork("index");
  await cancelAfter(3000, byName, () => expect(network.sent()).toBe(1));
  // The title index has no request of its own yet: it waits for the index requested before.
  await cancelAfter(3000, byTitle, () => expect(network.sent()).toBe(1));
  network.recover();
  expect(await byTitle()).toHaveProperty("status");
  expect(network.sent("title-index.json")).toBe(1);
});

it("a stalled download does not make every later cancel request the others again", async () => {
  const network = stubNetwork(PACK, "title-index.json");
  await cancelAfter(5000, byName, () => expect(network.sent()).toBe(1));
  for (const _ of [1, 2, 3]) {
    await cancelAfter(1000, byTitle, () => expect(network.sent("title-index.json")).toBe(1));
  }
  const last = byTitle();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(network.sent("title-index.json")).toBe(1);
  network.answerStalled(1);
  expect(await last).toHaveProperty("status");
});
