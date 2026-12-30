// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cheatShardUrl,
  createCheatDatabaseClient,
  parseCheatDatabaseIndex,
  type CheatDatabaseEntry,
  type CheatSystemShard,
} from "../../src/lib/cheats/index.ts";

const entry: CheatDatabaseEntry = {
  platform: "Nintendo - Super Nintendo Entertainment System",
  slug: "nintendo-super-nintendo-entertainment-system",
  cheatSystem: "snes",
  file: "cheats-nintendo-super-nintendo-entertainment-system.json",
  rawBytes: 100,
  sha256: "c".repeat(64),
  games: 1,
  cheats: 1,
};

const identifyIndex = {
  format: "rom-weaver-identify-system-pack-v1",
  sources: {
    libretro: { url: "https://github.com/libretro/libretro-database", revision: "abc123", license: "CC-BY-SA-4.0" },
  },
  systems: [],
  cheats: [entry],
};

describe("cheat database index", () => {
  it("reads the cheat rows and the Libretro source out of the identify index", () => {
    expect(parseCheatDatabaseIndex(identifyIndex)).toEqual({
      sourceRevision: "abc123",
      sourceUrl: "https://github.com/libretro/libretro-database",
      license: "CC-BY-SA-4.0",
      entries: [entry],
    });
  });

  it("treats an index without cheat rows or with a malformed row as unavailable", () => {
    expect(parseCheatDatabaseIndex({ ...identifyIndex, cheats: undefined })).toBeUndefined();
    expect(parseCheatDatabaseIndex({ ...identifyIndex, cheats: [{ ...entry, sha256: "short" }] })).toBeUndefined();
    expect(parseCheatDatabaseIndex({ ...identifyIndex, cheats: [{ ...entry, cheatSystem: "n64" }] })).toBeUndefined();
    expect(parseCheatDatabaseIndex({ ...identifyIndex, cheats: [{ ...entry, file: "../x.json" }] })).toBeUndefined();
    expect(parseCheatDatabaseIndex({ ...identifyIndex, sources: {} })).toBeUndefined();
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["text", "index"],
  ])("treats a %s index as unavailable", (_name, index) => {
    expect(parseCheatDatabaseIndex(index)).toBeUndefined();
  });

  it("treats an index without sources as unavailable", () => {
    expect(parseCheatDatabaseIndex({ ...identifyIndex, sources: undefined })).toBeUndefined();
  });

  it.each([
    ["is null", null],
    ["is text", "row"],
    ["has no platform", { ...entry, platform: undefined }],
    ["has an empty platform", { ...entry, platform: "" }],
    ["has a list for a platform", { ...entry, platform: ["snes"] }],
    ["has no slug", { ...entry, slug: undefined }],
    ["has no file", { ...entry, file: undefined }],
    ["has no cheat system", { ...entry, cheatSystem: undefined }],
    ["has a negative size", { ...entry, rawBytes: -1 }],
    ["has a fractional size", { ...entry, rawBytes: 1.5 }],
    ["has a text size", { ...entry, rawBytes: "100" }],
    ["has a digest that is too long", { ...entry, sha256: `${entry.sha256}0` }],
    ["has a digest with a prefix", { ...entry, sha256: `x${entry.sha256}` }],
    ["has a backslash in its file name", { ...entry, file: "..\\x.json" }],
  ])("treats the whole index as unavailable when one row %s", (_name, row) => {
    expect(parseCheatDatabaseIndex({ ...identifyIndex, cheats: [entry, row] })).toBeUndefined();
  });

  it("accepts an empty shard and counts missing totals as zero", () => {
    const row = { ...entry, cheats: "many", games: undefined, rawBytes: 0 };
    expect(parseCheatDatabaseIndex({ ...identifyIndex, cheats: [row] })?.entries).toEqual([
      { ...entry, cheats: 0, games: 0, rawBytes: 0 },
    ]);
  });

  it("falls back to the Libretro database's license", () => {
    const libretro = { ...identifyIndex.sources.libretro, license: undefined };
    expect(parseCheatDatabaseIndex({ ...identifyIndex, sources: { libretro } })?.license).toBe("CC-BY-SA-4.0");
  });
});

/** A worker that answers nothing by itself; the test sends its events. */
const createSilentWorker = () => {
  const listeners = new Map<string, (event: unknown) => void>();
  const posted: Array<{ id: number }> = [];
  const terminate = vi.fn();
  const worker = {
    addEventListener: (name: string, listener: (event: unknown) => void) => listeners.set(name, listener),
    postMessage: (message: { id: number }) => posted.push(message),
    terminate,
  } as unknown as Worker;
  const emit = (name: string, data?: unknown) => listeners.get(name)?.({ data });
  return { emit, posted, terminate, worker };
};

/** How a request stands once the events sent so far are handled. An unanswered one fails at once, without a wait. */
const outcomeOf = (request: Promise<CheatSystemShard>) =>
  Promise.race([
    request.then(
      (shard) => ({ shard }),
      (error: Error) => ({ error: error.message }),
    ),
    new Promise((resolve) => setTimeout(() => resolve("still open"), 0)),
  ]);

const BASE = "https://rom-weaver.test/";
const shardOf = (system: CheatSystemShard["system"]): CheatSystemShard => ({ schemaVersion: 1, system, games: [] });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("cheat database worker client", () => {
  it("shares one worker and matches answers to requests in any order", async () => {
    const { emit, posted, worker } = createSilentWorker();
    const createWorker = vi.fn(() => worker);
    const client = createCheatDatabaseClient(createWorker, BASE);
    const first = client.loadShard(entry);
    const second = client.loadShard(entry);

    emit("message", { id: posted[1]?.id, shard: shardOf("gb") });
    emit("message", { id: posted[0]?.id, shard: shardOf("snes") });

    expect(await outcomeOf(first)).toEqual({ shard: shardOf("snes") });
    expect(await outcomeOf(second)).toEqual({ shard: shardOf("gb") });
    expect(createWorker).toHaveBeenCalledOnce();
  });

  it("ignores an answer to a request it did not make", async () => {
    const { emit, posted, worker } = createSilentWorker();
    const client = createCheatDatabaseClient(() => worker, BASE);
    const request = client.loadShard(entry);

    expect(() => emit("message", { id: 999, shard: shardOf("gb") })).not.toThrow();
    emit("message", { id: posted[0]?.id, shard: shardOf("snes") });
    expect(await outcomeOf(request)).toEqual({ shard: shardOf("snes") });
  });

  it("rejects with the worker's reason, or when an answer has no shard", async () => {
    const { emit, posted, worker } = createSilentWorker();
    const client = createCheatDatabaseClient(() => worker, BASE);
    const failed = client.loadShard(entry);
    const empty = client.loadShard(entry);

    emit("message", { error: "digest mismatch", id: posted[0]?.id });
    emit("message", { id: posted[1]?.id });

    expect(await outcomeOf(failed)).toEqual({ error: "digest mismatch" });
    expect(await outcomeOf(empty)).toEqual({ error: "The cheat database worker returned no shard." });
  });

  it("rejects every open request when the worker stops", async () => {
    const { emit, worker } = createSilentWorker();
    const client = createCheatDatabaseClient(() => worker, BASE);
    const requests = [client.loadShard(entry), client.loadShard(entry)];
    emit("error");
    for (const request of requests)
      expect(await outcomeOf(request)).toEqual({ error: "The cheat database worker stopped." });
  });

  it("rejects open requests on close and starts a new worker for the next one", async () => {
    const workers = [createSilentWorker(), createSilentWorker()];
    const createWorker = vi.fn(() => workers[createWorker.mock.calls.length - 1]?.worker as Worker);
    const client = createCheatDatabaseClient(createWorker, BASE);
    const open = client.loadShard(entry);
    client.close();
    expect(await outcomeOf(open)).toEqual({ error: "The cheat database client closed." });
    expect(workers[0]?.terminate).toHaveBeenCalledOnce();

    const next = client.loadShard(entry);
    workers[1]?.emit("message", { id: workers[1].posted[0]?.id, shard: shardOf("snes") });
    expect(await outcomeOf(next)).toEqual({ shard: shardOf("snes") });
  });

  it("can be closed before it starts a worker", () => {
    const createWorker = vi.fn();
    expect(() => createCheatDatabaseClient(createWorker, BASE).close()).not.toThrow();
    expect(createWorker).not.toHaveBeenCalled();
  });

  it("rejects, rather than throws, when the shard has no usable URL", async () => {
    const createWorker = vi.fn();
    await expect(createCheatDatabaseClient(createWorker, "not a url").loadShard(entry)).rejects.toThrow(/invalid url/i);
    expect(createWorker).not.toHaveBeenCalled();
  });

  it("starts its own module worker by default", () => {
    const started = vi.fn();
    vi.stubGlobal(
      "Worker",
      class {
        addEventListener = vi.fn();
        postMessage = vi.fn();
        constructor(url: string, options: WorkerOptions) {
          started(url, options);
        }
      },
    );
    const client = createCheatDatabaseClient(undefined, BASE);
    void client.loadShard(entry);
    expect(started).toHaveBeenCalledWith(
      expect.stringContaining("cheat-database.worker"),
      expect.objectContaining({ type: "module" }),
    );
  });
});

describe("cheat database loader", () => {
  it("builds the same identify asset URL the service worker's pack table carries", () => {
    const url = cheatShardUrl(entry, "https://rom-weaver.test/apply");
    expect(url.href).toBe(`https://rom-weaver.test/assets/identify-${entry.file}?sha256=${entry.sha256}`);
  });

  it("requests one same-origin shard through the dedicated worker", async () => {
    const shard: CheatSystemShard = { schemaVersion: 1, system: "snes", games: [] };
    const listeners = new Map<string, EventListener>();
    const postMessage = vi.fn((message: { id: number }) => {
      listeners.get("message")?.({ data: { id: message.id, shard } } as unknown as Event);
    });
    const terminate = vi.fn();
    const worker = {
      addEventListener: vi.fn((name: string, listener: EventListener) => listeners.set(name, listener)),
      postMessage,
      terminate,
    } as unknown as Worker;
    const client = createCheatDatabaseClient(() => worker, "https://rom-weaver.test/");

    await expect(client.loadShard(entry)).resolves.toEqual(shard);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        entry,
        url: `https://rom-weaver.test/assets/identify-${entry.file}?sha256=${entry.sha256}`,
      }),
    );
    client.close();
    expect(terminate).toHaveBeenCalledOnce();
  });
});
