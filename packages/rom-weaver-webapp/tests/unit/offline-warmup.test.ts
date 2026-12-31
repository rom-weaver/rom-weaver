import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOfflineWarmup, type WarmupProgress } from "../../src/webapp/offline-warmup.ts";
import { createOfflineCopyPolicy } from "../../src/webapp/pwa/offline-copy-policy.ts";
import { offlineInstallPercent } from "../../src/webapp/pwa/offline-install-percent.ts";

const SCOPE = "https://example.test/";
const EMULATORJS_CACHE = "emulatorjs-4.2.3";
const IDENTIFY_CACHE = "identify-optional";
const INSTALL_START_CACHE = "offline-policy";
const EMULATORJS_VERSION = "4.2.3";

const sha256Hex = async (text: string) => {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

class FakeCache {
  entries = new Map<string, Response>();
  keysCallCount = 0;
  matchCallCount = 0;
  async keys() {
    this.keysCallCount += 1;
    return [...this.entries.keys()].map((url) => new Request(url));
  }
  async match(request: RequestInfo | URL) {
    this.matchCallCount += 1;
    const url = typeof request === "string" ? request : request instanceof URL ? request.href : request.url;
    const hit = this.entries.get(url);
    return hit ? hit.clone() : undefined;
  }
  async put(request: RequestInfo | URL, response: Response) {
    const url = typeof request === "string" ? request : request instanceof URL ? request.href : request.url;
    this.entries.set(url, response);
  }
  async delete(request: RequestInfo | URL) {
    const url = typeof request === "string" ? request : request instanceof URL ? request.href : request.url;
    return this.entries.delete(url);
  }
}

class FakeCacheStorage {
  caches = new Map<string, FakeCache>();
  async keys() {
    return [...this.caches.keys()];
  }
  async open(name: string) {
    let cache = this.caches.get(name);
    if (!cache) {
      cache = new FakeCache();
      this.caches.set(name, cache);
    }
    return cache as unknown as Cache;
  }
}

const manifest = {
  version: EMULATORJS_VERSION,
  files: [
    { path: "loader.js", sizeBytes: 3 },
    { path: "cores/core.wasm", sizeBytes: 5 },
    { path: "cores/extra.data", sizeBytes: 7 },
  ],
};

const PACK_BODY = "pack-bytes";

const MIB = 1024 * 1024;

const buildGroups = async () => [
  {
    id: "optional-computers",
    label: "Computers",
    packs: [
      {
        sha256: await sha256Hex(PACK_BODY),
        sizeBytes: PACK_BODY.length,
        url: `assets/identify-computers.pack?sha256=${await sha256Hex(PACK_BODY)}`,
      },
    ],
  },
];

const createFetcher = () =>
  vi.fn(async (input: Request | string) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.endsWith("emulatorjs/manifest.json")) return Response.json(manifest);
    if (url.includes("emulatorjs/data/")) return new Response("emulatorjs-asset");
    if (url.includes("identify-computers.pack")) return new Response(PACK_BODY);
    return new Response("missing", { status: 404 });
  });

/** URLs a fetcher was called with; the warm-up passes a Request for packs. */
const fetchedUrls = (fetcher: ReturnType<typeof createFetcher>) =>
  fetcher.mock.calls.map(([input]) => (typeof input === "string" ? input : input.url));

let cacheStorage: FakeCacheStorage;

beforeEach(() => {
  cacheStorage = new FakeCacheStorage();
  vi.stubGlobal("caches", cacheStorage);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const createWarmup = async (
  fetcher = createFetcher(),
  options: Partial<Parameters<typeof createOfflineWarmup>[0]> = {},
) =>
  createOfflineWarmup({
    emulatorJsCacheName: EMULATORJS_CACHE,
    emulatorJsVersion: EMULATORJS_VERSION,
    fetchForWarmup: fetcher,
    identifyOptionalCacheName: IDENTIFY_CACHE,
    identifyOptionalGroups: await buildGroups(),
    installStartCacheName: INSTALL_START_CACHE,
    log: () => undefined,
    precacheVersion: "build-a",
    // Fixture files are a few bytes, so any small-file budget would fold every file into one pump.
    roundSmallFileBytes: 0,
    scope: SCOPE,
    ...options,
  });

/** One file per pump, for tests that assert queue ordering. */
const createSerialWarmup = async (fetcher = createFetcher()) => createWarmup(fetcher, { emulatorJsBatchSize: 1 });

/**
 * Optional groups are opt-in, so a test that expects one to download has to
 * tick it first - the same act the settings checkbox performs.
 */
const createWarmupWithOptionalGroup = async (
  fetcher = createFetcher(),
  options: Partial<Parameters<typeof createOfflineWarmup>[0]> = {},
) => {
  const warmup = await createWarmup(fetcher, options);
  await warmup.setIdentifyGroupWanted("optional-computers", true);
  return warmup;
};

describe("offline warm-up (service worker side)", () => {
  it("restricts data-saver pumps to requested groups without downloading emulator files", async () => {
    const fetcher = createFetcher();
    const warmup = await createWarmupWithOptionalGroup(fetcher);
    expect(await warmup.runNextUnit(undefined, ["optional-computers"])).toMatchObject({
      unit: "identify-group:optional-computers",
      ready: false,
    });
    expect(await warmup.runNextUnit(undefined, ["optional-computers"])).toMatchObject({ unit: null, ready: false });
    expect(fetchedUrls(fetcher).filter((url) => url.includes("emulatorjs/data/"))).toEqual([]);
    expect(fetchedUrls(fetcher).filter((url) => url.includes("identify-computers.pack"))).toHaveLength(1);
    // Completing a bounded request must not discard the ordinary offline queue.
    expect(await warmup.runNextUnit()).toMatchObject({ ready: true, unit: "emulatorjs:cores/extra.data" });
    expect(fetchedUrls(fetcher).filter((url) => url.includes("emulatorjs/data/"))).toHaveLength(3);
  });

  it("finishes the install and keeps it ready after a worker restart when the lockfile has file digests", async () => {
    const digest = await sha256Hex("emulatorjs-asset");
    const options = {
      emulatorJsFiles: Object.fromEntries(manifest.files.map((file) => [file.path, digest])),
      identifyOptionalGroups: [],
    };
    const warmup = await createWarmup(createFetcher(), options);
    expect(await warmup.runNextUnit()).toMatchObject({ cachedFiles: 3, pendingUnits: 0, ready: true, totalFiles: 3 });

    const restartedFetcher = createFetcher();
    const restarted = await createWarmup(restartedFetcher, options);
    expect(await restarted.getReadyState()).toMatchObject({ ready: true });
    expect(fetchedUrls(restartedFetcher)).toEqual([]);
  });

  it("does not cache an emulator file whose bytes differ from the lockfile digest", async () => {
    const digest = await sha256Hex("emulatorjs-asset");
    const files = Object.fromEntries(manifest.files.map((file) => [file.path, digest]));
    files["cores/core.wasm"] = await sha256Hex("the released core");
    const warmup = await createWarmup(createFetcher(), { emulatorJsFiles: files, identifyOptionalGroups: [] });
    await expect(warmup.runNextUnit()).rejects.toThrow("cores/core.wasm");
    const cache = await cacheStorage.open(EMULATORJS_CACHE);
    const urls = (await cache.keys()).map((request) => request.url);
    expect(urls.filter((url) => url.endsWith("cores/core.wasm"))).toEqual([]);
    expect(urls.filter((url) => url.endsWith("loader.js"))).toHaveLength(1);
  });

  it("does not download unrelated units for empty, unknown, or unselected group requests", async () => {
    const fetcher = createFetcher();
    const warmup = await createWarmup(fetcher);
    for (const groupIds of [[], ["missing"], ["optional-computers"]]) {
      expect(await warmup.runNextUnit(undefined, groupIds)).toMatchObject({ unit: null, ready: false });
    }
    expect(fetchedUrls(fetcher).filter((url) => !url.endsWith("manifest.json"))).toEqual([]);
  });

  it("serves a pack it cannot store when storage is full", async () => {
    const group = (await buildGroups())[0];
    const warmup = await createWarmupWithOptionalGroup(createFetcher());
    const cache = await cacheStorage.open(IDENTIFY_CACHE);
    vi.spyOn(cache, "put").mockRejectedValue(new DOMException("Quota exceeded.", "QuotaExceededError"));

    const response = await warmup.serveOptionalIdentifyPack(new Request(new URL(group.packs[0].url, SCOPE).href));

    await expect(response.text()).resolves.toBe(PACK_BODY);
  });

  it("serves a pack online without caching while disabled and restores the selected group on download", async () => {
    const policy = createOfflineCopyPolicy("offline-policy", SCOPE);
    const fetcher = createFetcher();
    const group = (await buildGroups())[0];
    const warmup = await createWarmupWithOptionalGroup(fetcher, { policy });
    await policy.setEnabled(false);
    warmup.reset();
    const packUrl = new URL(group.packs[0].url, SCOPE).href;
    const response = await warmup.serveOptionalIdentifyPack(new Request(packUrl));
    expect(await response.text()).toBe(PACK_BODY);
    expect(await (await cacheStorage.open(IDENTIFY_CACHE)).match(packUrl)).toBeUndefined();
    const requestsBeforePump = fetcher.mock.calls.length;
    expect(await warmup.runNextUnit()).toMatchObject({ ready: false });
    expect(fetcher.mock.calls.length).toBe(requestsBeforePump);
    await policy.setEnabled(true);
    for (let index = 0; index < 4 && !(await warmup.getReadyState()).ready; index += 1) {
      await warmup.runNextUnit();
    }
    expect(await warmup.getReadyState()).toMatchObject({ ready: true });
    expect(await (await cacheStorage.open(IDENTIFY_CACHE)).match(packUrl)).toBeDefined();
  });

  it("updates transferred sizes before the next file in the batch finishes", async () => {
    let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
    const fetcher = createFetcher();
    const fallback = fetcher.getMockImplementation();
    fetcher.mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.endsWith("emulatorjs/manifest.json"))
        return Response.json({ ...manifest, files: manifest.files.slice(0, 2) });
      if (url.endsWith("/loader.js"))
        return new Response("one", { headers: { "content-length": "2", "content-encoding": "br" } });
      if (url.endsWith("/core.wasm"))
        return new Response(
          new ReadableStream<Uint8Array>({
            start: (controller) => {
              stream = controller;
            },
          }),
        );
      if (!fallback) throw new Error("Missing fallback fetcher");
      return fallback(input);
    });
    const warmup = await createWarmup(fetcher);
    const interims: unknown[] = [];
    const pump = warmup.runNextUnit((state) => interims.push(state));
    try {
      await vi.waitFor(() =>
        expect(interims).toContainEqual(expect.objectContaining({ cachedFiles: 1, transferredBytes: 2, ready: false })),
      );
      stream?.enqueue(new Uint8Array(2));
      await vi.waitFor(() =>
        expect(interims.at(-1)).toMatchObject({ cachedBytes: 5, transferredBytes: 2, ready: false }),
      );
      stream?.enqueue(new Uint8Array(3));
      stream?.close();
      expect(await pump).toMatchObject({ cachedFiles: 2, transferredBytes: 7, ready: true });
    } finally {
      stream?.error(new Error("test stream cleanup"));
      await pump.catch(() => undefined);
    }
  });

  it("reports cached transfer sizes across restarts and excludes unselected groups", async () => {
    const emulatorCache = await cacheStorage.open(EMULATORJS_CACHE);
    await emulatorCache.put(
      `${SCOPE}emulatorjs/data/loader.js`,
      new Response("one", {
        headers: { "content-encoding": "br", "content-length": "2" },
      }),
    );
    const group = (await buildGroups())[0];
    const identifyCache = await cacheStorage.open(IDENTIFY_CACHE);
    await identifyCache.put(
      new URL(group.packs[0].url, SCOPE).href,
      new Response(PACK_BODY, {
        headers: { "content-encoding": "br", "x-rom-weaver-encoded-size": "4" },
      }),
    );
    const warmup = await createWarmup();
    expect(await warmup.getReadyState()).toMatchObject({ transferredBytes: 2, transferBytesIncomplete: false });
    await emulatorCache.put(
      `${SCOPE}emulatorjs/data/cores/core.wasm`,
      new Response("five!", {
        headers: { "content-encoding": "br" },
      }),
    );
    expect(await warmup.getReadyState()).toMatchObject({ transferredBytes: 2, transferBytesIncomplete: true });
    await warmup.setIdentifyGroupWanted(group.id, true);
    expect(await warmup.getReadyState()).toMatchObject({ transferredBytes: 6, transferBytesIncomplete: true });
    const restarted = await createWarmup();
    expect(await restarted.getReadyState()).toMatchObject({ transferredBytes: 6, transferBytesIncomplete: true });
    await restarted.setIdentifyGroupWanted(group.id, false);
    expect(await restarted.getReadyState()).toMatchObject({ transferredBytes: 2, transferBytesIncomplete: true });
  });

  it("always warms a required group and never offers it as a choice", async () => {
    const fetcher = createFetcher();
    const warmup = await createWarmup(fetcher, {
      identifyOptionalGroups: [{ ...(await buildGroups())[0], id: "default", label: "Built-in", required: true }],
    });
    // Settings only lists groups a user may actually turn off.
    expect(await warmup.getIdentifyGroupState()).toEqual([]);
    await expect(warmup.setIdentifyGroupWanted("default", false)).rejects.toThrow("always kept offline");

    // It is queued and counted without anyone ticking anything.
    expect((await warmup.getReadyState()).totalBytes).toBe(3 + 5 + 7 + PACK_BODY.length);
    while (!(await warmup.runNextUnit()).ready) {
      // drain
    }
    expect(fetchedUrls(fetcher).some((url) => url.includes("identify-computers.pack"))).toBe(true);
  });

  it("leaves optional groups out of the warm-up until they are ticked", async () => {
    const fetcher = createFetcher();
    const warmup = await createWarmup(fetcher);
    // Drain: only the emulatorjs files are queued, never the optional group.
    const units: Array<string | null> = [];
    for (let pump = 0; pump < 6; pump += 1) units.push((await warmup.runNextUnit()).unit);
    expect(units.filter((unit) => unit?.startsWith("identify-group:"))).toEqual([]);
    expect(fetchedUrls(fetcher).some((url) => url.includes("identify-computers.pack"))).toBe(false);

    // An untouched optional group is not part of the offline set, so a finished
    // emulatorjs warm-up is genuinely ready.
    const state = await warmup.getReadyState();
    expect(state.ready).toBe(true);
    expect(state.totalBytes).toBe(3 + 5 + 7);
  });

  it("downloads a group once it is ticked and forgets it when unticked", async () => {
    const warmup = await createWarmup();
    let groups = await warmup.getIdentifyGroupState();
    expect(groups).toEqual([
      {
        id: "optional-computers",
        installed: false,
        label: "Computers",
        packs: 1,
        sizeBytes: PACK_BODY.length,
        wanted: false,
      },
    ]);

    groups = await warmup.setIdentifyGroupWanted("optional-computers", true);
    expect(groups[0]?.wanted).toBe(true);
    expect((await warmup.getReadyState()).totalBytes).toBe(3 + 5 + 7 + PACK_BODY.length);
    while (!(await warmup.runNextUnit()).ready) {
      // drain
    }
    expect((await warmup.getIdentifyGroupState())[0]?.installed).toBe(true);

    // Unticking deletes the packs and the marker, and drops the group from the totals.
    groups = await warmup.setIdentifyGroupWanted("optional-computers", false);
    expect(groups[0]).toMatchObject({ installed: false, wanted: false });
    const identifyCache = cacheStorage.caches.get(IDENTIFY_CACHE);
    expect([...(identifyCache?.entries.keys() ?? [])].some((url) => url.includes("identify-computers.pack"))).toBe(
      false,
    );
    expect((await warmup.getReadyState()).totalBytes).toBe(3 + 5 + 7);
  });

  it("keeps an already-installed group ticked when the opt-in list is first read", async () => {
    const first = await createWarmup();
    // Simulate the pre-opt-in world: the group was installed with no wanted list.
    await first.installIdentifyGroup("optional-computers");
    const identifyCache = cacheStorage.caches.get(IDENTIFY_CACHE);
    identifyCache?.entries.delete("https://example.test/__rom-weaver-identify-wanted__");

    const second = await createWarmup();
    expect((await second.getIdentifyGroupState())[0]).toMatchObject({ installed: true, wanted: true });
  });

  it("counts the app's own precache into the totals", async () => {
    const warmup = await createWarmupWithOptionalGroup(createFetcher(), {
      precacheState: async () => ({ cachedBytes: 40, cachedFiles: 2, totalBytes: 100, totalFiles: 5 }),
    });
    const state = await warmup.getReadyState();
    expect(state.totalBytes).toBe(100 + 3 + 5 + 7 + PACK_BODY.length);
    expect(state.cachedBytes).toBe(40);
    expect(state.totalFiles).toBe(5 + manifest.files.length + 1);
    expect(state.cachedFiles).toBe(2);
  });

  it("starts the file-paced tail at the first state sent at 90% or more, and clears it below", async () => {
    const { attach, record } = (await createWarmup()).installProgress;
    // Every file weighs 16 KiB on top of its bytes.
    // Sizes are in 16 KiB units.
    // With 900 units of bytes and 100 files the install weighs 1000 units.
    // A state's fraction is (bytes + files) / 1000.
    const unit = 16 * 1024;
    const state = (cachedUnits: number, cachedFiles: number, totalFiles = 100) => ({
      cachedBytes: cachedUnits * unit,
      cachedFiles,
      totalBytes: 900 * unit,
      totalFiles,
    });
    // The first state fixes the install's start, so it opens empty and nothing is shifted.
    expect((await record(state(0, 0))).fileTail).toBeUndefined();
    // 470 + 30 of 1000: 50%.
    expect((await record(state(470, 30))).fileTail).toBeUndefined();
    // 890 + 60 of 1000: 95%.
    expect((await record(state(890, 60))).fileTail).toEqual({ cachedFiles: 60, fraction: 0.95 });
    // 899 + 91 of 1000: 99%.
    expect((await record(state(899, 91))).fileTail).toEqual({ cachedFiles: 60, fraction: 0.95 });
    // A snapshot gets the current tail and cannot restart or clear it.
    // 880 + 40 of 1000: 92%.
    expect((await attach(state(880, 40))).fileTail).toEqual({ cachedFiles: 60, fraction: 0.95 });
    // 460 + 40 of 1000: 50%.
    expect((await attach(state(460, 40))).fileTail).toBeUndefined();
    // 899 + 40 of 1020 (120 files): 92%, but the file total differs from the tail's.
    expect((await attach(state(899, 40, 120))).fileTail).toBeUndefined();
    expect((await record(state(899, 91))).fileTail).toEqual({ cachedFiles: 60, fraction: 0.95 });
    // Evicted files and a changed file total each restart the tail where it stands.
    // 899 + 50 of 1000: 94.9%.
    expect((await record(state(899, 50))).fileTail).toEqual({ cachedFiles: 50, fraction: 0.949 });
    // 899 + 70 of 1020: 95%.
    expect((await record(state(899, 70, 120))).fileTail).toEqual({ cachedFiles: 70, fraction: 0.95 });
    // 445 + 55 of 1020: 49%.
    expect((await record(state(445, 55, 120))).fileTail).toBeUndefined();
    // 894 + 75 of 1020: 95%.
    expect((await record(state(894, 75, 120))).fileTail).toEqual({ cachedFiles: 75, fraction: 0.95 });
  });

  it("sends counts relative to the install's start, and starts fresh after a complete state", async () => {
    const { attach, record } = (await createWarmup()).installProgress;
    const state = (cachedBytes: number, cachedFiles: number) => ({
      cachedBytes,
      cachedFiles,
      totalBytes: 1000,
      totalFiles: 20,
    });
    // An update that kept most files: 850 of 1000 bytes and 17 of 20 files are already cached.
    // Unshifted it is (850 + 17 * 16384) / (1000 + 20 * 16384) = 85%.
    const first = await record(state(850, 17));
    expect(first).toMatchObject({ cachedBytes: 0, cachedFiles: 0, totalBytes: 150, totalFiles: 3 });
    expect(offlineInstallPercent(first)).toBe(0);
    // 50 bytes and 1 file past the start: (50 + 16384) / (150 + 3 * 16384) = 16434 / 49302 = 33%.
    const later = await record(state(900, 18));
    expect(later).toMatchObject({ cachedBytes: 50, cachedFiles: 1, totalBytes: 150, totalFiles: 3 });
    expect(offlineInstallPercent(later)).toBe(33);
    expect(await attach(state(900, 18))).toMatchObject({
      cachedBytes: 50,
      cachedFiles: 1,
      totalBytes: 150,
      totalFiles: 3,
    });
    // Files removed below the start move the start down to them: 800 bytes and 16 files.
    expect(await record(state(800, 16))).toMatchObject({
      cachedBytes: 0,
      cachedFiles: 0,
      totalBytes: 200,
      totalFiles: 4,
    });
    expect(await record(state(850, 17))).toMatchObject({
      cachedBytes: 50,
      cachedFiles: 1,
      totalBytes: 200,
      totalFiles: 4,
    });
    // A complete state is sent as it is and ends the install.
    expect(await record({ cachedBytes: 1000, cachedFiles: 20, totalBytes: 1000, totalFiles: 20 })).toEqual({
      cachedBytes: 1000,
      cachedFiles: 20,
      totalBytes: 1000,
      totalFiles: 20,
    });
    // The next install starts from its own first state: 300 bytes and 5 files, not 850 and 17.
    expect(await record(state(300, 5))).toMatchObject({
      cachedBytes: 0,
      cachedFiles: 0,
      totalBytes: 700,
      totalFiles: 15,
    });
    expect(await record(state(400, 7))).toMatchObject({
      cachedBytes: 100,
      cachedFiles: 2,
      totalBytes: 700,
      totalFiles: 15,
    });
  });

  it("keeps the install's start across a worker restart, and forgets it on reset", async () => {
    const state = (cachedBytes: number, cachedFiles: number) => ({
      cachedBytes,
      cachedFiles,
      totalBytes: 1000,
      totalFiles: 20,
    });
    const stored = async () =>
      (
        await (
          await caches.open(INSTALL_START_CACHE)
        ).match(new URL("/__rom-weaver-install-start__?build=build-a", SCOPE).href)
      )?.json();
    await (await createWarmup()).installProgress.record(state(850, 17));
    await vi.waitFor(async () => expect(await stored()).toEqual({ cachedBytes: 850, cachedFiles: 17 }));
    // A worker the browser restarted builds a new warm-up and reads the stored start.
    const restarted = await createWarmup();
    expect(await restarted.installProgress.attach(state(900, 18))).toMatchObject({
      cachedBytes: 50,
      cachedFiles: 1,
      totalBytes: 150,
      totalFiles: 3,
    });
    // Every byte is in but one file is uncached.
    // The install is not complete, so the start stays.
    expect(await restarted.installProgress.record({ ...state(1000, 19) })).toMatchObject({
      cachedBytes: 150,
      cachedFiles: 2,
      totalBytes: 150,
      totalFiles: 3,
    });
    restarted.reset();
    await vi.waitFor(async () => expect(await stored()).toBeUndefined());
    expect(await restarted.installProgress.record(state(300, 5))).toMatchObject({
      cachedBytes: 0,
      cachedFiles: 0,
      totalBytes: 700,
      totalFiles: 15,
    });
  });

  it("ignores a start another build left unfinished, and never deletes a newer build's start", async () => {
    const state = (cachedBytes: number, cachedFiles: number) => ({
      cachedBytes,
      cachedFiles,
      totalBytes: 1000,
      totalFiles: 20,
    });
    const startPaths = async () =>
      (await (await caches.open(INSTALL_START_CACHE)).keys()).map((request) => new URL(request.url).search);
    // Build A's install stopped at 100 bytes and 2 files and never completed.
    await (await createWarmup()).installProgress.record(state(100, 2));
    await vi.waitFor(async () => expect(await startPaths()).toHaveLength(1));
    // Build B updates with 850 bytes and 17 files kept, and counts from there.
    const buildB = await createWarmup(createFetcher(), { precacheVersion: "build-b" });
    expect(await buildB.installProgress.record(state(850, 17))).toMatchObject({
      cachedBytes: 0,
      cachedFiles: 0,
      totalBytes: 150,
      totalFiles: 3,
    });
    await vi.waitFor(async () => expect((await startPaths()).sort()).toEqual(["?build=build-a", "?build=build-b"]));
    // Build A's worker still runs during B's install. A start it stores, and its install completing, leave B's start in place.
    // A restarted B keeps counting from it.
    const buildA = await createWarmup();
    await buildA.installProgress.record(state(900, 18));
    await buildA.installProgress.record(state(1000, 20));
    await vi.waitFor(async () => expect(await startPaths()).toEqual(["?build=build-b"]));
    const restartedB = await createWarmup(createFetcher(), { precacheVersion: "build-b" });
    expect(await restartedB.installProgress.attach(state(900, 18))).toMatchObject({
      cachedBytes: 50,
      cachedFiles: 1,
      totalBytes: 150,
      totalFiles: 3,
    });
    // Once build B's worker activates, the starts other builds left are removed, and B's stays.
    await restartedB.installProgress.clearOtherBuilds();
    expect(await startPaths()).toEqual(["?build=build-b"]);
    await restartedB.installProgress.record(state(1000, 20));
    await vi.waitFor(async () => expect(await startPaths()).toEqual([]));
  });

  it("sends the tail with pump progress, and the percentage never drops while the install crosses 90%", async () => {
    // The 18 MiB file carries the install past 90% of its weight.
    // The 1 MiB file finishes it.
    const body = {
      version: EMULATORJS_VERSION,
      files: [
        { path: "big.js", sizeBytes: 18 * MIB },
        { path: "small.js", sizeBytes: MIB },
      ],
    };
    const fetcher = vi.fn(async (input: Request | string) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.endsWith("emulatorjs/manifest.json")) return Response.json(body);
      return new Response("emulatorjs-asset");
    });
    const warmup = await createWarmup(fetcher, { emulatorJsBatchSize: 1, identifyOptionalGroups: [] });
    const sent: WarmupProgress[] = [];
    while (!sent.at(-1)?.ready) sent.push(await warmup.runNextUnit((progress) => sent.push(progress)));
    const percents = sent.map((progress) => offlineInstallPercent(progress) ?? -1);
    expect(percents).toEqual([...percents].sort((left, right) => left - right));
    // After big.js: (18 MiB + 16 KiB) / (19 MiB + 32 KiB) is about 94.7%.
    const fileWeight = 16 * 1024;
    const tailStates = sent.filter(
      (progress) =>
        !progress.ready &&
        (progress.cachedBytes + progress.cachedFiles * fileWeight) /
          (progress.totalBytes + progress.totalFiles * fileWeight) >=
          0.9,
    );
    expect(tailStates.length).toBeGreaterThan(0);
    for (const progress of tailStates) expect(progress).toHaveProperty("fileTail");
  });

  it("moves the percentage while a large file downloads past 90%", async () => {
    // big.js is still arriving as the install crosses 90% of its weight.
    // Both files are left to cache.
    const body = {
      version: EMULATORJS_VERSION,
      files: [
        { path: "big.js", sizeBytes: 19 * MIB },
        { path: "small.js", sizeBytes: MIB },
      ],
    };
    const fetcher = vi.fn(async (input: Request | string) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.endsWith("emulatorjs/manifest.json")) return Response.json(body);
      let left = url.endsWith("big.js") ? 76 : 4;
      return new Response(
        new ReadableStream<Uint8Array>({
          async pull(controller) {
            // Yield a task so each chunk gets its own progress report.
            await new Promise((resolve) => setTimeout(resolve, 1));
            controller.enqueue(new Uint8Array(MIB / 4));
            left -= 1;
            if (left === 0) controller.close();
          },
        }),
      );
    });
    const warmup = await createWarmup(fetcher, { emulatorJsBatchSize: 1, identifyOptionalGroups: [] });
    const sent: WarmupProgress[] = [];
    while (!sent.at(-1)?.ready) sent.push(await warmup.runNextUnit((progress) => sent.push(progress)));
    const percents = sent.map((progress) => offlineInstallPercent(progress) ?? -1);
    expect(percents).toEqual([...percents].sort((left, right) => left - right));
    const duringBigFile = sent
      .filter((progress) => progress.unit === "emulatorjs:big.js" && progress.fileTail)
      .filter((progress) => (progress.unitLoadedBytes ?? 0) < 19 * MIB)
      .map((progress) => offlineInstallPercent(progress));
    expect(new Set(duringBigFile).size).toBeGreaterThan(2);
  });

  it("cannot finish offline preparation while app files remain missing", async () => {
    let appReady = false;
    const warmup = await createWarmup(createFetcher(), {
      precacheState: async () => ({
        cachedBytes: appReady ? 10 : 0,
        cachedFiles: appReady ? 1 : 0,
        totalBytes: 10,
        totalFiles: 1,
      }),
    });
    await warmup.runNextUnit();
    expect(await warmup.getReadyState()).toMatchObject({ ready: false, pendingUnits: 1 });
    appReady = true;
    expect(await warmup.getReadyState()).toMatchObject({ ready: true, pendingUnits: 0 });
  });

  it("leaves the precache out of the totals when its state cannot be read", async () => {
    const warmup = await createWarmupWithOptionalGroup(createFetcher(), {
      precacheState: async () => {
        throw new Error("sizes unavailable");
      },
    });
    const state = await warmup.getReadyState();
    expect(state.totalBytes).toBe(3 + 5 + 7 + PACK_BODY.length);
    expect(state.cachedBytes).toBe(0);
  });

  it("reports not-ready with full byte totals before any download", async () => {
    const warmup = await createWarmupWithOptionalGroup();
    const state = await warmup.getReadyState();
    expect(state.ready).toBe(false);
    expect(state.totalBytes).toBe(3 + 5 + 7 + PACK_BODY.length);
    expect(state.cachedBytes).toBe(0);
    expect(state.pendingUnits).toBe(4);
  });

  it("reads each partial cache inventory once per ready-state snapshot", async () => {
    const warmup = await createWarmupWithOptionalGroup();
    const identifyCacheBefore = cacheStorage.caches.get(IDENTIFY_CACHE);
    const identifyMatchesBefore = identifyCacheBefore?.matchCallCount ?? 0;
    await warmup.getReadyState();
    const emulatorJsCache = cacheStorage.caches.get(EMULATORJS_CACHE);
    const identifyCache = cacheStorage.caches.get(IDENTIFY_CACHE);
    expect(emulatorJsCache?.keysCallCount).toBe(1);
    expect(emulatorJsCache?.matchCallCount).toBe(2);
    expect(identifyCache?.keysCallCount).toBe(1);
    // One marker read per group. The opt-in list is memoised by the ticking
    // above, so a snapshot does not re-read it.
    expect((identifyCache?.matchCallCount ?? 0) - identifyMatchesBefore).toBe(1);
  });

  it("pumps units to completion, writes markers, and flips ready", async () => {
    const warmup = await createSerialWarmup();
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    let progress = await warmup.runNextUnit();
    expect(progress.unit).toBe("identify-group:optional-computers");
    expect(progress.ready).toBe(false);
    progress = await warmup.runNextUnit();
    expect(progress.unit).toBe("emulatorjs:loader.js");
    progress = await warmup.runNextUnit();
    expect(progress.unit).toBe("emulatorjs:cores/core.wasm");
    progress = await warmup.runNextUnit();
    expect(progress.unit).toBe("emulatorjs:cores/extra.data");
    expect(progress.ready).toBe(true);
    expect(progress.cachedBytes).toBe(progress.totalBytes);

    const emulatorCache = cacheStorage.caches.get(EMULATORJS_CACHE);
    const marker = await emulatorCache?.match(`${SCOPE.replace(/\/$/, "")}/__rom-weaver-emulatorjs-complete__`);
    expect(await marker?.text()).toBe(EMULATORJS_VERSION);
  });

  it("derives ready across a restart from cache contents alone", async () => {
    const first = await createWarmupWithOptionalGroup();
    while (!(await first.runNextUnit()).ready) {
      // drain
    }
    const second = await createWarmup();
    const state = await second.getReadyState();
    expect(state.ready).toBe(true);
    expect(state.pendingUnits).toBe(0);
  });

  it("keeps download totals after an offline worker restart", async () => {
    const first = await createWarmup();
    await first.runNextUnit();
    const before = await first.getReadyState();
    const offline = vi.fn(async () => {
      throw new Error("offline");
    });
    const restarted = await createWarmup(offline);
    expect(await restarted.getReadyState()).toEqual(before);
    expect(offline).not.toHaveBeenCalled();
  });

  it("reports a transfer size for every entry a header or the encoding can settle", async () => {
    const warmup = await createWarmup();
    const cache = await cacheStorage.open("rom-weaver-runtime");
    await cache.put(
      "https://example.test/stamped.html",
      new Response("0123456789", { headers: { "content-encoding": "br", "x-rom-weaver-encoded-size": "4" } }),
    );
    await cache.put(
      "https://example.test/with-length.js",
      new Response("0123456789", { headers: { "content-encoding": "gzip", "content-length": "6" } }),
    );
    await cache.put("https://example.test/identity.css", new Response("0123456789"));
    await cache.put(
      "https://example.test/unmeasured.html",
      new Response("0123456789", { headers: { "content-encoding": "br" } }),
    );

    const sizes = Object.fromEntries(
      (await warmup.getCachedFiles()).map((file) => [new URL(file.url).pathname, file.compressedBytes]),
    );
    expect(sizes).toEqual({
      "/identity.css": 10,
      "/stamped.html": 4,
      "/unmeasured.html": null,
      "/with-length.js": 6,
    });
  });

  it("lists cached files with sizes and without internal completion markers", async () => {
    const warmup = await createSerialWarmup();
    await warmup.runNextUnit();
    await warmup.runNextUnit();
    const runtimeCache = await cacheStorage.open("rom-weaver-runtime");
    await runtimeCache.put("https://example.test/__rom-weaver-coep-mode__", new Response("credentialless"));

    const measured: number[] = [];
    const files = await warmup.getCachedFiles(() => measured.push(1));
    // The fake responses carry no Content-Length and no Content-Encoding, so
    // they were transferred exactly as they are stored.
    expect(files).toEqual([
      {
        cache: EMULATORJS_CACHE,
        compressedBytes: 16,
        sizeBytes: 16,
        url: "https://example.test/emulatorjs/data/cores/core.wasm",
      },
      {
        cache: EMULATORJS_CACHE,
        compressedBytes: 16,
        sizeBytes: 16,
        url: "https://example.test/emulatorjs/data/loader.js",
      },
      {
        cache: EMULATORJS_CACHE,
        compressedBytes: new TextEncoder().encode(JSON.stringify(manifest)).byteLength,
        sizeBytes: new TextEncoder().encode(JSON.stringify(manifest)).byteLength,
        url: "https://example.test/emulatorjs/manifest.json",
      },
    ]);
    expect(measured).toHaveLength(3);
  });

  it("treats a new emulatorjs version as not ready", async () => {
    const first = await createWarmup();
    while (!(await first.runNextUnit()).ready) {
      // drain
    }
    const fetcher = createFetcher();
    const upgraded = createOfflineWarmup({
      emulatorJsCacheName: "emulatorjs-5.0.0",
      emulatorJsVersion: "5.0.0",
      fetchForWarmup: fetcher,
      identifyOptionalCacheName: IDENTIFY_CACHE,
      identifyOptionalGroups: await buildGroups(),
      installStartCacheName: INSTALL_START_CACHE,
      precacheVersion: "build-a",
      log: () => undefined,
      scope: SCOPE,
    });
    const state = await upgraded.getReadyState();
    expect(state.ready).toBe(false);
  });

  it("removes packs and markers this build does not list and keeps the rest", async () => {
    const warmup = await createWarmupWithOptionalGroup();
    await warmup.installIdentifyGroup("optional-computers");
    const cache = cacheStorage.caches.get(IDENTIFY_CACHE);
    const current = [...(cache?.entries.keys() ?? [])];
    await cache?.put(`${SCOPE}assets/identify-computers.pack?sha256=replaced`, new Response("old pack"));
    await cache?.put(`${SCOPE}__rom-weaver-identify-group__/dropped-group`, new Response("old marker"));

    await warmup.removeOutdatedIdentifyPacks();

    expect(current.some((url) => url.includes("identify-computers.pack"))).toBe(true);
    expect(current).toContain(`${SCOPE}__rom-weaver-identify-wanted__`);
    expect([...(cache?.entries.keys() ?? [])]).toEqual(current);
    expect((await warmup.getIdentifyGroupState())[0]).toMatchObject({ installed: true, wanted: true });
  });

  it("downloads wanted identify groups before emulatorjs files without a bump", async () => {
    const warmup = await createSerialWarmup();
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    expect((await warmup.runNextUnit()).unit).toBe("identify-group:optional-computers");
    expect((await warmup.runNextUnit()).unit).toBe("emulatorjs:loader.js");
    expect((await warmup.runNextUnit()).unit).toBe("emulatorjs:cores/core.wasm");
  });

  it("still downloads every emulatorjs file and completes after the identify groups", async () => {
    const warmup = await createSerialWarmup();
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    const units: Array<string | null> = [];
    let state = await warmup.runNextUnit();
    units.push(state.unit);
    while (!state.ready) {
      state = await warmup.runNextUnit();
      units.push(state.unit);
    }
    const firstEmulator = units.findIndex((unit) => unit?.startsWith("emulatorjs:"));
    const lastIdentify = units.map((unit) => unit?.startsWith("identify-group:")).lastIndexOf(true);
    expect(lastIdentify).toBeGreaterThanOrEqual(0);
    expect(lastIdentify).toBeLessThan(firstEmulator);
    expect(units.filter((unit) => unit?.startsWith("emulatorjs:"))).toEqual([
      "emulatorjs:loader.js",
      "emulatorjs:cores/core.wasm",
      "emulatorjs:cores/extra.data",
    ]);
  });

  it("keeps downloading emulatorjs files while a wanted identify pack keeps failing", async () => {
    const fetcher = createFetcher();
    const base = fetcher.getMockImplementation();
    fetcher.mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("identify-computers.pack")) return new Response("tampered-bytes");
      return base ? base(input) : new Response("missing", { status: 404 });
    });
    const warmup = await createSerialWarmup(fetcher);
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    const units: Array<string | null> = [];
    let failures = 0;
    for (let pump = 0; pump < 8; pump += 1) {
      try {
        units.push((await warmup.runNextUnit()).unit);
      } catch {
        failures += 1;
      }
    }
    expect(failures).toBeGreaterThan(0);
    for (const unit of ["emulatorjs:loader.js", "emulatorjs:cores/core.wasm", "emulatorjs:cores/extra.data"]) {
      expect(units).toContain(unit);
    }
    const cached = (await warmup.getCachedFiles()).map((file) => new URL(file.url).pathname);
    expect(cached.filter((path) => path.includes("emulatorjs/data/"))).toHaveLength(manifest.files.length);
    expect((await warmup.getReadyState()).ready).toBe(false);
  });

  it("installs a deferred identify group once its pack recovers", async () => {
    let broken = true;
    const fetcher = createFetcher();
    const base = fetcher.getMockImplementation();
    fetcher.mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("identify-computers.pack")) {
        return broken ? new Response("server error", { status: 500 }) : new Response(PACK_BODY);
      }
      return base ? base(input) : new Response("missing", { status: 404 });
    });
    const warmup = await createSerialWarmup(fetcher);
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    await expect(warmup.runNextUnit()).rejects.toThrow();
    for (let pump = 0; pump < 3; pump += 1) await warmup.runNextUnit();
    expect((await warmup.getReadyState()).ready).toBe(false);
    broken = false;
    let state = await warmup.runNextUnit();
    expect(state.unit).toBe("identify-group:optional-computers");
    for (let pump = 0; pump < 4 && !state.ready; pump += 1) state = await warmup.runNextUnit();
    expect(state.ready).toBe(true);
  });

  it("caches the rest of a group's packs when one pack fails", async () => {
    const digest = await sha256Hex(PACK_BODY);
    const packNames = ["identify-a.pack", "identify-b.pack", "identify-c.pack"];
    const group = {
      id: "optional-computers",
      label: "Computers",
      packs: packNames.map((name) => ({
        sha256: digest,
        sizeBytes: PACK_BODY.length,
        url: `assets/${name}?sha256=${digest}`,
      })),
    };
    let broken = true;
    const fetcher = createFetcher();
    const base = fetcher.getMockImplementation();
    fetcher.mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("identify-b.pack") && broken) return new Response("missing", { status: 404 });
      if (packNames.some((name) => url.includes(name))) return new Response(PACK_BODY);
      return base ? base(input) : new Response("missing", { status: 404 });
    });
    const warmup = await createWarmup(fetcher, { emulatorJsBatchSize: 1, identifyOptionalGroups: [group] });
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    await expect(warmup.runNextUnit()).rejects.toThrow();
    const cachedPacks = async () =>
      (await warmup.getCachedFiles())
        .map((file) => new URL(file.url).pathname)
        .filter((path) => path.endsWith(".pack"))
        .sort();
    expect(await cachedPacks()).toEqual(["/assets/identify-a.pack", "/assets/identify-c.pack"]);
    expect((await warmup.getIdentifyGroupState())[0]).toMatchObject({ id: "optional-computers", installed: false });
    for (let pump = 0; pump < 3; pump += 1) await warmup.runNextUnit();
    broken = false;
    const before = fetchedUrls(fetcher).length;
    let state = await warmup.runNextUnit();
    expect(state.unit).toBe("identify-group:optional-computers");
    // Only the missing pack is fetched again.
    expect(
      fetchedUrls(fetcher)
        .slice(before)
        .filter((url) => url.endsWith(`?sha256=${digest}`)),
    ).toEqual([expect.stringContaining("identify-b.pack")]);
    for (let pump = 0; pump < 4 && !state.ready; pump += 1) state = await warmup.runNextUnit();
    expect(state.ready).toBe(true);
    expect(await cachedPacks()).toHaveLength(3);
  });

  const buildManyPackGroup = async (count: number) => {
    const digest = await sha256Hex(PACK_BODY);
    const names = Array.from({ length: count }, (_, index) => `identify-${index}.pack`);
    const group = {
      id: "optional-computers",
      label: "Computers",
      packs: names.map((name) => ({
        sha256: digest,
        sizeBytes: PACK_BODY.length,
        url: `assets/${name}?sha256=${digest}`,
      })),
    };
    const fetcher = createFetcher();
    const base = fetcher.getMockImplementation();
    return {
      digest,
      fetcher,
      group,
      names,
      setPackBody: (body: (url: string) => Response) =>
        fetcher.mockImplementation(async (input) => {
          const url = typeof input === "string" ? input : input.url;
          if (names.some((name) => url.includes(name))) return body(url);
          return base ? base(input) : new Response("missing", { status: 404 });
        }),
    };
  };
  const packFetches = (fetcher: ReturnType<typeof createFetcher>) =>
    fetchedUrls(fetcher).filter((url) => url.includes(".pack"));

  it("stops a group install at the first storage error", async () => {
    const { fetcher, group, setPackBody } = await buildManyPackGroup(10);
    setPackBody(() => new Response(PACK_BODY));
    const warmup = await createWarmup(fetcher, { emulatorJsBatchSize: 1, identifyOptionalGroups: [group] });
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    const cache = (await cacheStorage.open(IDENTIFY_CACHE)) as unknown as {
      put: (...args: unknown[]) => Promise<void>;
    };
    const put = cache.put.bind(cache);
    cache.put = async (request, response) => {
      if (String((request as Request).url ?? request).includes(".pack")) {
        throw new DOMException("full", "QuotaExceededError");
      }
      return put(request, response as Response);
    };
    await expect(warmup.runNextUnit()).rejects.toThrow("full");
    expect(packFetches(fetcher)).toHaveLength(1);
    expect((await warmup.getIdentifyGroupState())[0]).toMatchObject({ installed: false });
  });

  it("stops a group install after three pack verification failures", async () => {
    const { fetcher, group, setPackBody } = await buildManyPackGroup(6);
    setPackBody(() => new Response("wrong-bytes"));
    const warmup = await createWarmup(fetcher, { emulatorJsBatchSize: 1, identifyOptionalGroups: [group] });
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    await expect(warmup.runNextUnit()).rejects.toThrow();
    expect(packFetches(fetcher)).toHaveLength(3);
    expect((await warmup.getIdentifyGroupState())[0]).toMatchObject({ installed: false });
  });

  it("tries packs that failed last time after the rest of the group", async () => {
    const { fetcher, group, names, setPackBody } = await buildManyPackGroup(6);
    const broken = names.slice(0, 3);
    setPackBody((url) =>
      broken.some((name) => url.includes(name)) ? new Response("missing", { status: 404 }) : new Response(PACK_BODY),
    );
    const warmup = await createWarmup(fetcher, { identifyOptionalGroups: [group] });
    await expect(warmup.installIdentifyGroup("optional-computers")).rejects.toThrow();
    await expect(warmup.installIdentifyGroup("optional-computers")).rejects.toThrow();
    const cachedPacks = (await warmup.getCachedFiles())
      .map((file) => new URL(file.url).pathname)
      .filter((path) => path.endsWith(".pack"))
      .sort();
    expect(cachedPacks).toEqual(["/assets/identify-3.pack", "/assets/identify-4.pack", "/assets/identify-5.pack"]);
  });

  it("downloads small EmulatorJS files in one pump without exceeding the batch concurrency", async () => {
    let active = 0;
    let maxActive = 0;
    const fetcher = createFetcher();
    const base = fetcher.getMockImplementation();
    fetcher.mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.url;
      if (!url.includes("emulatorjs/data/")) return base ? base(input) : new Response("missing", { status: 404 });
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 0));
      active -= 1;
      return new Response("emulatorjs-asset");
    });
    const warmup = await createWarmup(fetcher, { emulatorJsBatchSize: 2, roundSmallFileBytes: 1024 });
    expect(await warmup.runNextUnit()).toMatchObject({ ready: true });
    expect(fetchedUrls(fetcher).filter((url) => url.includes("emulatorjs/data/"))).toHaveLength(3);
    expect(maxActive).toBe(2);
  });

  it("caches the rest of an EmulatorJS batch when one file fails and moves it behind the queue", async () => {
    let broken = true;
    const fetcher = createFetcher();
    const base = fetcher.getMockImplementation();
    fetcher.mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.url;
      if (broken && url.includes("emulatorjs/data/loader.js")) return new Response("missing", { status: 404 });
      return base ? base(input) : new Response("missing", { status: 404 });
    });
    const warmup = await createWarmup(fetcher, { emulatorJsBatchSize: 2 });
    await expect(warmup.runNextUnit()).rejects.toThrow();
    const cached = (await warmup.getCachedFiles()).map((file) => new URL(file.url).pathname);
    expect(cached).toContain("/emulatorjs/data/cores/core.wasm");
    expect(cached).not.toContain("/emulatorjs/data/loader.js");
    // The failed file now trails the remaining queue, so the next batch is the last file plus the retry.
    broken = false;
    const before = fetchedUrls(fetcher).length;
    const state = await warmup.runNextUnit();
    expect(state.unit).toBe("emulatorjs:cores/extra.data");
    expect(fetchedUrls(fetcher).slice(before)).toEqual([
      expect.stringContaining("cores/extra.data"),
      expect.stringContaining("loader.js"),
    ]);
  });

  it("rejects installIdentifyGroup for a partly failed group without marking or wanting it", async () => {
    const { fetcher, group, names, setPackBody } = await buildManyPackGroup(3);
    setPackBody((url) =>
      url.includes(names[1] as string) ? new Response("missing", { status: 404 }) : new Response(PACK_BODY),
    );
    const warmup = await createWarmup(fetcher, { identifyOptionalGroups: [group] });
    await expect(warmup.installIdentifyGroup("optional-computers")).rejects.toThrow();
    const cachedPacks = (await warmup.getCachedFiles())
      .map((file) => new URL(file.url).pathname)
      .filter((path) => path.endsWith(".pack"))
      .sort();
    expect(cachedPacks).toEqual(["/assets/identify-0.pack", "/assets/identify-2.pack"]);
    expect((await warmup.getIdentifyGroupState())[0]).toMatchObject({ installed: false, wanted: false });
  });

  it("bumps emulatorjs files ahead of identify groups", async () => {
    const warmup = await createSerialWarmup();
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    // A bump before the queue exists builds it first, then reorders; let that settle.
    warmup.bumpPriority({ kind: "emulatorjs" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await warmup.runNextUnit()).unit).toBe("emulatorjs:loader.js");
    expect((await warmup.runNextUnit()).unit).toBe("emulatorjs:cores/core.wasm");
  });

  it("bumps identify groups back to the front after an emulatorjs bump", async () => {
    const warmup = await createSerialWarmup();
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    warmup.bumpPriority({ kind: "emulatorjs" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await warmup.runNextUnit()).unit).toBe("emulatorjs:loader.js");
    warmup.bumpPriority({ groupIds: ["optional-computers"], kind: "identify-groups" });
    expect((await warmup.runNextUnit()).unit).toBe("identify-group:optional-computers");
    expect((await warmup.runNextUnit()).unit).toBe("emulatorjs:cores/core.wasm");
  });

  it("keeps identify-before-emulatorjs order when the queue is rebuilt after a restart", async () => {
    const warmup = await createSerialWarmup();
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    warmup.reset();
    expect((await warmup.runNextUnit()).unit).toBe("identify-group:optional-computers");
    expect((await warmup.runNextUnit()).unit).toBe("emulatorjs:loader.js");
  });

  it("reports fast chunks while cache reads are blocked", async () => {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    const fetcher = createFetcher();
    const fallback = fetcher.getMockImplementation();
    fetcher.mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.url;
      // Each file weighs 16 KiB on top of its bytes.
      // The chunks are MiB to move the percentage.
      if (url.endsWith("emulatorjs/manifest.json")) {
        return Response.json({
          version: EMULATORJS_VERSION,
          files: [
            { path: "loader.js", sizeBytes: 3 * MIB },
            { path: "cores/core.wasm", sizeBytes: 5 },
            { path: "cores/extra.data", sizeBytes: 7 },
          ],
        });
      }
      if (url.endsWith("/loader.js")) {
        return new Response(
          new ReadableStream<Uint8Array>({
            start(stream) {
              controller = stream;
            },
          }),
        );
      }
      if (!fallback) throw new Error("Missing fallback fetcher");
      return fallback(input);
    });
    const warmup = await createSerialWarmup(fetcher);
    const interims: number[] = [];
    let now = Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const pump = warmup.runNextUnit((progress) => interims.push(progress.unitLoadedBytes ?? 0));
    let releaseCache: () => void = () => undefined;
    const cacheGate = new Promise<void>((resolve) => {
      releaseCache = resolve;
    });
    let keys: ReturnType<typeof vi.spyOn> | undefined;
    try {
      await vi.waitFor(() => expect(controller).toBeDefined());
      controller?.enqueue(new Uint8Array(MIB));
      await vi.waitFor(() => expect(interims).toContain(MIB));
      const cache = await cacheStorage.open(EMULATORJS_CACHE);
      const readKeys = cache.keys.bind(cache);
      keys = vi.spyOn(cache, "keys").mockImplementation(async () => {
        await cacheGate;
        return readKeys();
      });
      now += 50;
      controller?.enqueue(new Uint8Array(MIB));
      await vi.waitFor(() => expect(interims).toContain(2 * MIB));
      releaseCache();
      controller?.enqueue(new Uint8Array(MIB));
      controller?.close();
      expect(await pump).toMatchObject({ cachedFiles: 1 });
    } finally {
      releaseCache();
      controller?.error(new Error("test stream cleanup"));
      await pump.catch(() => undefined);
      clock.mockRestore();
      keys?.mockRestore();
    }
  });

  it("streams interim byte progress with the in-flight unit's name and size", async () => {
    const warmup = await createSerialWarmup();
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    const interims: Array<{ cachedBytes: number; detail: unknown; unitLoadedBytes: number | null }> = [];
    const progress = await warmup.runNextUnit((interim) => {
      interims.push({
        cachedBytes: interim.cachedBytes,
        detail: interim.detail,
        unitLoadedBytes: interim.unitLoadedBytes,
      });
    });
    // At least the immediate start event fires, naming the unit before bytes land.
    expect(interims.length).toBeGreaterThan(0);
    expect(interims[0]).toMatchObject({ detail: { kind: "identify-group", name: "Computers" } });
    expect(progress.detail).toEqual({ kind: "identify-group", name: "Computers" });
    expect(progress.unitLoadedBytes).toBeNull();
    expect(progress.cachedFiles).toBe(1);
    expect(progress.totalFiles).toBe(4);
  });

  it("does not double-count a unit's already-cached bytes in interim progress", async () => {
    const warmup = await createSerialWarmup();
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    const groups = await buildGroups();
    const packUrl = new URL(groups[0].packs[0].url, SCOPE).href;
    // Cache the group's only pack on demand, then warm that group first: its
    // bytes sit in both the baseline and the per-unit credit, and the interim
    // counter must still never exceed what is really cached.
    await warmup.serveOptionalIdentifyPack(new Request(packUrl));
    warmup.bumpPriority({ groupIds: ["optional-computers"], kind: "identify-groups" });
    const interimCachedBytes: number[] = [];
    const progress = await warmup.runNextUnit((interim) => {
      interimCachedBytes.push(interim.cachedBytes);
    });
    expect(progress.unit).toBe("identify-group:optional-computers");
    expect(interimCachedBytes.length).toBeGreaterThan(0);
    for (const cachedBytes of interimCachedBytes) {
      expect(cachedBytes).toBeLessThanOrEqual(progress.cachedBytes);
    }
    expect(progress.cachedBytes).toBe(PACK_BODY.length);
  });

  it("counts a partially cached group's packs without its marker", async () => {
    const warmup = await createWarmupWithOptionalGroup();
    const groups = await buildGroups();
    const packUrl = new URL(groups[0].packs[0].url, SCOPE).href;
    await warmup.serveOptionalIdentifyPack(new Request(packUrl));
    const state = await warmup.getReadyState();
    expect(state.ready).toBe(false);
    expect(state.cachedFiles).toBe(1);
    expect(state.cachedBytes).toBe(PACK_BODY.length);
  });

  it("serializes concurrent pumps so no unit is skipped", async () => {
    const warmup = await createSerialWarmup();
    const [first, second] = await Promise.all([warmup.runNextUnit(), warmup.runNextUnit()]);
    expect(first.unit).toBe("emulatorjs:loader.js");
    expect(second.unit).toBe("emulatorjs:cores/core.wasm");
    let progress = await warmup.runNextUnit();
    progress = await warmup.runNextUnit();
    expect(progress.ready).toBe(true);
    expect(progress.cachedBytes).toBe(progress.totalBytes);
  });

  it("downloads a batch of emulatorjs files in one pump, largest first in the label", async () => {
    const warmup = await createWarmup();
    const interims: Array<{ cachedBytes: number; detail: unknown; unitTotalBytes: number | null }> = [];
    const progress = await warmup.runNextUnit((interim) => {
      interims.push({
        cachedBytes: interim.cachedBytes,
        detail: interim.detail,
        unitTotalBytes: interim.unitTotalBytes,
      });
    });
    // One pump caches every emulatorjs file and writes the completion marker.
    expect(progress.unit).toBe("emulatorjs:cores/extra.data");
    expect(progress.cachedFiles).toBe(3);
    expect(interims[0]).toMatchObject({
      detail: { kind: "emulatorjs", name: "cores/extra.data (+2)" },
      unitTotalBytes: 3 + 5 + 7,
    });
    for (const interim of interims) {
      expect(interim.cachedBytes).toBeLessThanOrEqual(progress.cachedBytes);
    }
    const emulatorCache = cacheStorage.caches.get(EMULATORJS_CACHE);
    const marker = await emulatorCache?.match(`${SCOPE.replace(/\/$/, "")}/__rom-weaver-emulatorjs-complete__`);
    expect(await marker?.text()).toBe(EMULATORJS_VERSION);
    // Only the identify group remains.
    expect((await warmup.runNextUnit()).ready).toBe(true);
  });

  it("rejects a manifest with missing sizes or unsafe paths", async () => {
    const badManifests = [
      { files: [{ path: "loader.js" }], version: EMULATORJS_VERSION },
      { files: [{ path: "../../evil.js", sizeBytes: 1 }], version: EMULATORJS_VERSION },
      { files: [{ path: "/abs.js", sizeBytes: 1 }], version: EMULATORJS_VERSION },
    ];
    for (const bad of badManifests) {
      cacheStorage = new FakeCacheStorage();
      vi.stubGlobal("caches", cacheStorage);
      const fetcher = vi.fn(async (input: Request | string) => {
        const url = typeof input === "string" ? input : input.url;
        if (url.endsWith("emulatorjs/manifest.json")) return Response.json(bad);
        if (url.includes("identify-computers.pack")) return new Response(PACK_BODY);
        return new Response("missing", { status: 404 });
      });
      const warmup = await createWarmup(fetcher);
      // The invalid manifest is rejected: no NaN totals, no fetch outside
      // emulatorjs/data/, and readiness stays false.
      const state = await warmup.getReadyState();
      expect(state.ready).toBe(false);
      expect(Number.isNaN(state.totalBytes)).toBe(false);
      const fetched = fetcher.mock.calls.map(([input]) => (typeof input === "string" ? input : input.url));
      expect(fetched.some((url) => url.includes("evil"))).toBe(false);
    }
  });

  it("rejects a pack missing from this worker's table instead of looking offline", async () => {
    const warmup = await createWarmup();
    await buildGroups();
    await expect(
      warmup.serveOptionalIdentifyPack(new Request(new URL("identify/unknown-pack.bin", SCOPE).href)),
    ).rejects.toThrow(/pack table/);
  });

  it("serves an optional pack on demand without a group marker and verifies its checksum", async () => {
    const warmup = await createWarmup();
    const groups = await buildGroups();
    const packUrl = new URL(groups[0].packs[0].url, SCOPE).href;
    const response = await warmup.serveOptionalIdentifyPack(new Request(packUrl));
    expect(await response.text()).toBe(PACK_BODY);
    const cache = cacheStorage.caches.get(IDENTIFY_CACHE);
    expect(await cache?.match(packUrl)).toBeDefined();
    // The group marker is written only by a full install, not by on-demand serves.
    const marker = await cache?.match(`${SCOPE.replace(/\/$/, "")}/__rom-weaver-identify-group__/optional-computers`);
    expect(marker).toBeUndefined();
  });

  it("rejects an optional pack whose checksum does not match", async () => {
    const fetcher = vi.fn(async (input: Request | string) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("identify-computers.pack")) return new Response("tampered-bytes");
      return new Response("missing", { status: 404 });
    });
    const warmup = await createWarmup(fetcher);
    const groups = await buildGroups();
    const packUrl = new URL(groups[0].packs[0].url, SCOPE).href;
    await expect(warmup.serveOptionalIdentifyPack(new Request(packUrl))).rejects.toThrow(/checksum/);
  });

  it("retries an original pack after the origin recovers from corrupt bytes", async () => {
    let attempts = 0;
    const fetcher = vi.fn(async () => {
      attempts += 1;
      return new Response(attempts === 1 ? "tampered-bytes" : PACK_BODY);
    });
    const warmup = await createWarmup(fetcher);
    const groups = await buildGroups();
    const request = new Request(new URL(groups[0].packs[0].url, SCOPE));
    await expect(warmup.serveOptionalIdentifyPack(request)).rejects.toThrow(/checksum/);
    expect(await (await warmup.serveOptionalIdentifyPack(request)).text()).toBe(PACK_BODY);
    expect(attempts).toBe(2);
  });

  it("installIdentifyGroup writes the group marker with the pack revision", async () => {
    const warmup = await createWarmup();
    const result = await warmup.installIdentifyGroup("optional-computers");
    expect(result).toMatchObject({ id: "optional-computers", installed: true, packs: 1 });
    const cache = cacheStorage.caches.get(IDENTIFY_CACHE);
    const marker = await cache?.match(`${SCOPE.replace(/\/$/, "")}/__rom-weaver-identify-group__/optional-computers`);
    expect(marker).toBeDefined();
  });
});

describe("offline warm-up install weight", () => {
  const weightedPack = async () => [
    {
      id: "optional-computers",
      label: "Computers",
      packs: [
        {
          sha256: await sha256Hex(PACK_BODY),
          sizeBytes: 10,
          transferSizeBytes: 4,
          url: `assets/identify-computers.pack?sha256=${await sha256Hex(PACK_BODY)}`,
        },
      ],
    },
  ];
  const twoPackGroup = async () => {
    const second = "second-pack";
    const group = await weightedPack();
    group[0].packs.push({
      sha256: await sha256Hex(second),
      sizeBytes: 12,
      transferSizeBytes: 6,
      url: `assets/identify-computers-two.pack?sha256=${await sha256Hex(second)}`,
    });
    return group;
  };
  const weightedManifest = {
    version: EMULATORJS_VERSION,
    files: [
      { path: "loader.js", sizeBytes: 3, transferSizeBytes: 1 },
      { path: "cores/core.wasm", sizeBytes: 5, transferSizeBytes: 2 },
      { path: "cores/extra.data", sizeBytes: 7 },
    ],
  };
  const fetcherFor = (body: unknown) =>
    vi.fn(async (input: Request | string) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.endsWith("emulatorjs/manifest.json")) return Response.json(body);
      if (url.includes("emulatorjs/data/")) return new Response("emulatorjs-asset");
      if (url.includes("identify-computers.pack")) return new Response(PACK_BODY);
      return new Response("missing", { status: 404 });
    });

  it("weights totals and cached bytes by transfer size, falling back to the stored size", async () => {
    const warmup = await createWarmup(fetcherFor(weightedManifest), { identifyOptionalGroups: await weightedPack() });
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    expect(await warmup.getReadyState()).toMatchObject({ cachedBytes: 0, totalBytes: 1 + 2 + 7 + 4 });
    while (!(await warmup.runNextUnit()).ready) {
      // Pump to completion.
    }
    expect(await warmup.getReadyState()).toMatchObject({ cachedBytes: 14, ready: true, totalBytes: 14 });
  });

  it("scales in-flight EmulatorJS bytes to the file's weight and caps them at it", async () => {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = {
      version: EMULATORJS_VERSION,
      files: [{ path: "loader.js", sizeBytes: 8 * MIB, transferSizeBytes: 2 * MIB }],
    };
    const fetcher = vi.fn(async (input: Request | string) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.endsWith("emulatorjs/manifest.json")) return Response.json(body);
      return new Response(
        new ReadableStream<Uint8Array>({
          start: (streamController) => {
            controller = streamController;
          },
        }),
      );
    });
    const warmup = await createWarmup(fetcher, { identifyOptionalGroups: [] });
    const loaded: number[] = [];
    const cached: number[] = [];
    const pump = warmup.runNextUnit((progress) => {
      loaded.push(progress.unitLoadedBytes ?? 0);
      cached.push(progress.cachedBytes);
    });
    await vi.waitFor(() => expect(controller).toBeDefined());
    controller?.enqueue(new Uint8Array(4 * MIB));
    await vi.waitFor(() => expect(loaded).toContain(MIB));
    controller?.enqueue(new Uint8Array(40 * MIB));
    controller?.close();
    await pump;
    expect(Math.max(...loaded)).toBe(2 * MIB);
    expect(Math.max(...cached)).toBeLessThanOrEqual(2 * MIB);
  });

  it("scales in-flight pack bytes to the pack's weight", async () => {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    const fetcher = vi.fn(async (input: Request | string) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.endsWith("emulatorjs/manifest.json")) return Response.json({ version: EMULATORJS_VERSION, files: [] });
      return new Response(
        new ReadableStream<Uint8Array>({
          start: (streamController) => {
            controller = streamController;
          },
        }),
      );
    });
    const [group] = await weightedPack();
    const [pack] = group?.packs ?? [];
    const bigPack = [{ ...group, packs: [{ ...pack, sizeBytes: 10 * MIB, transferSizeBytes: 4 * MIB }] }];
    const warmup = await createWarmup(fetcher, { identifyOptionalGroups: bigPack });
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    const loaded: number[] = [];
    const pump = warmup.runNextUnit((progress) => loaded.push(progress.unitLoadedBytes ?? 0), ["optional-computers"]);
    await vi.waitFor(() => expect(controller).toBeDefined());
    controller?.enqueue(new Uint8Array(5 * MIB));
    await vi.waitFor(() => expect(loaded).toContain(2 * MIB));
    controller?.enqueue(new Uint8Array(5 * MIB));
    controller?.close();
    await pump.catch(() => undefined);
    expect(Math.max(...loaded)).toBeLessThanOrEqual(4 * MIB);
  });

  it("does not double-count a cached pack's weight in interim progress", async () => {
    const warmup = await createWarmup(fetcherFor(weightedManifest), { identifyOptionalGroups: await weightedPack() });
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    const groups = await weightedPack();
    await warmup.serveOptionalIdentifyPack(new Request(new URL(groups[0].packs[0].url, SCOPE).href));
    warmup.bumpPriority({ groupIds: ["optional-computers"], kind: "identify-groups" });
    const before = await warmup.getReadyState();
    // Start the install from nothing cached, so interim counts are not shifted.
    await warmup.installProgress.record({ ...before, cachedBytes: 0, cachedFiles: 0 });
    const cachedBytes: number[] = [];
    await warmup.runNextUnit((interim) => cachedBytes.push(interim.cachedBytes));
    const after = await warmup.getReadyState();
    expect(cachedBytes.length).toBeGreaterThan(0);
    // Interim progress never counts more than is cached once the unit lands.
    expect(Math.max(...cachedBytes)).toBeLessThanOrEqual(after.cachedBytes);
    expect(cachedBytes).toEqual([...cachedBytes].sort((left, right) => left - right));
  });

  it("ignores a malformed transferSizeBytes instead of rejecting the manifest", async () => {
    const body = {
      version: EMULATORJS_VERSION,
      files: [
        { path: "a.js", sizeBytes: 3, transferSizeBytes: "x" },
        { path: "b.js", sizeBytes: 5, transferSizeBytes: -1 },
        { path: "c.js", sizeBytes: 7, transferSizeBytes: 1.5 },
      ],
    };
    const warmup = await createWarmup(fetcherFor(body), { identifyOptionalGroups: [] });
    expect(await warmup.getReadyState()).toMatchObject({ totalBytes: 15 });
  });

  it("credits a partly cached group at its packs' weight", async () => {
    const warmup = await createWarmup(fetcherFor(weightedManifest), { identifyOptionalGroups: await twoPackGroup() });
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    const [first] = (await twoPackGroup())[0].packs;
    await warmup.serveOptionalIdentifyPack(new Request(new URL(first.url, SCOPE).href));
    // Cached pack: 4 of the group's 4 + 6 weight; nothing else is cached.
    expect(await warmup.getReadyState()).toMatchObject({ cachedBytes: 4, totalBytes: 1 + 2 + 7 + 4 + 6 });
  });

  it("starts a pack batch's interim progress at the cached pack's weight, not its stored size", async () => {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    const groups = await twoPackGroup();
    const fetcher = vi.fn(async (input: Request | string) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.endsWith("emulatorjs/manifest.json")) return Response.json({ version: EMULATORJS_VERSION, files: [] });
      if (url.includes("identify-computers.pack")) return new Response(PACK_BODY);
      return new Response(
        new ReadableStream<Uint8Array>({
          start: (streamController) => {
            controller = streamController;
          },
        }),
      );
    });
    const warmup = await createWarmup(fetcher, { identifyOptionalGroups: groups });
    await warmup.setIdentifyGroupWanted("optional-computers", true);
    await warmup.serveOptionalIdentifyPack(new Request(new URL(groups[0].packs[0].url, SCOPE).href));
    const loaded: number[] = [];
    const pump = warmup.runNextUnit((progress) => loaded.push(progress.unitLoadedBytes ?? 0), ["optional-computers"]);
    try {
      // The cached pack credits its weight (4) while the second pack's body is still pending.
      await vi.waitFor(() => expect(loaded).toContain(4));
      expect(Math.max(...loaded)).toBe(4);
    } finally {
      controller?.error(new Error("test stream cleanup"));
      await pump.catch(() => undefined);
    }
  });

  it("keeps interim progress at the true total when an EmulatorJS file is already cached", async () => {
    const warmup = await createWarmup(fetcherFor(weightedManifest), { identifyOptionalGroups: [] });
    const cache = await cacheStorage.open(EMULATORJS_CACHE);
    await cache.put(new Request(new URL("emulatorjs/data/loader.js", SCOPE).href), new Response("cached"));
    const cachedBytes: number[] = [];
    await warmup.runNextUnit((progress) => cachedBytes.push(progress.cachedBytes));
    expect(Math.max(...cachedBytes)).toBe(1 + 2 + 7);
  });
});
