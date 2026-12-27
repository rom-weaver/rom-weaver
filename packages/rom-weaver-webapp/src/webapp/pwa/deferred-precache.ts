import {
  bufferedResponse,
  createCachedTransferSizeReader,
  encodedSizeOf,
  isMultiplexedResponse,
  readWithByteProgress,
} from "./response-encoded-size.ts";
import { ROUND_SMALL_FILE_BYTES, takeDownloadBatch } from "./download-batch.ts";
import { installCredit, installWeight, type InstallWeighted } from "./install-weight.ts";
import { cacheWithDownloadLog } from "./offline-download-log.ts";
import { type OfflineCopyPolicy, writeIfRoom } from "./offline-copy-policy.ts";
import { PRECACHE_REQUEST_HEADER } from "./precache-request-header.mjs";

// Chrome opens at most 6 connections per host over HTTP/1.1.
// One stays free so page requests for uncached files skip the download queue.
const HTTP1_DOWNLOAD_CONCURRENCY = 5;
// HTTP/2 and HTTP/3 send every request over one connection, so page requests need no free slot.
// More downloads in flight spend less time idle on latency.
const MULTIPLEXED_DOWNLOAD_CONCURRENCY = 8;
const BATCH_FILE_LIMIT = 16;

type DeferredEntry = {
  url: string;
  revision?: string | null;
  sizeBytes?: number;
  transferSizeBytes?: number;
  /** URL of the JSON file that maps this page's `url`, and those of other pages, to its HTML. */
  pack?: string;
};

type DeferredState = {
  cachedBytes: number;
  cachedFiles: number;
  totalBytes: number;
  totalFiles: number;
  transferredBytes: number;
  transferBytesIncomplete: boolean;
};

// These describe the pack's own bytes, not the pages in it.
const PACK_ONLY_HEADERS = ["content-encoding", "content-length", "etag", "last-modified"];

/** Headers for a page read from `packResponse`: the host's site-wide headers with a page's type and caching. */
const packedPageHeaders = (packResponse: Response) => {
  const headers = new Headers(packResponse.headers);
  for (const name of PACK_ONLY_HEADERS) headers.delete(name);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-cache");
  return headers;
};

const createDeferredPrecache = ({
  entries,
  cacheName,
  scope,
  download,
  policy,
  selectEntries,
  log = () => undefined,
  roundSmallFileBytes = ROUND_SMALL_FILE_BYTES,
}: {
  entries: DeferredEntry[];
  cacheName: string;
  scope: string;
  download: (request: Request) => Promise<Response>;
  policy?: OfflineCopyPolicy;
  selectEntries?: (entries: readonly DeferredEntry[]) => Promise<readonly DeferredEntry[]>;
  log?: (message: string, details?: Record<string, unknown>) => void;
  /** Bytes a round may grow to by taking files past {@link BATCH_FILE_LIMIT}; see {@link ROUND_SMALL_FILE_BYTES}. */
  roundSmallFileBytes?: number;
}) => {
  const files = entries.map((entry) => {
    const url = new URL(entry.url, scope);
    const key = new URL(url);
    if (entry.revision) key.searchParams.set("__WB_REVISION__", entry.revision);
    const downloadUrl = new URL(url);
    // Directory URLs MUST avoid the index.html redirect used by static hosts.
    const isDirectory = downloadUrl.pathname.endsWith("/index.html");
    downloadUrl.pathname = downloadUrl.pathname.replace(/\/index\.html$/, "/");
    // Edge may cache directory fetches for an hour. Each build MUST use a unique key.
    // The root page keeps its plain URL, which each deploy purges.
    const isRoot = downloadUrl.href === new URL(scope).href;
    if (isDirectory && !isRoot && entry.revision) downloadUrl.searchParams.set("__WB_REVISION__", entry.revision);
    return { ...entry, entryUrl: entry.url, downloadUrl: downloadUrl.href, isDirectory, key: key.href, url: url.href };
  });
  const createDownloadRequest = (file: (typeof files)[number]) =>
    new Request(file.downloadUrl, {
      cache: file.revision ? "reload" : "default",
      // Lets the zone cache rule recognize a directory-index fetch.
      ...(file.isDirectory ? { headers: { [PRECACHE_REQUEST_HEADER]: "1" } } : {}),
    });
  const byUrl = new Map(files.map((file) => [file.url, file]));
  const requiredFiles = async () => {
    if (!selectEntries) return files;
    const required = new Set((await selectEntries(entries)).map((entry) => new URL(entry.url, scope).href));
    return files.filter((file) => required.has(file.url));
  };
  // One download per file. Every caller that joins it gets the same byte
  // progress, so a pump that arrives after the app requested the file itself
  // still reports that download as it happens instead of crediting the whole
  // file when it lands.
  type ObtainedFile = { response: Response; storageError?: unknown };
  type InFlight = { listeners: Set<(delta: number) => void>; loadedBytes: number; promise: Promise<ObtainedFile> };
  const inFlight = new Map<string, InFlight>();
  const progressListeners = new Set<(key: string, loadedBytes: number) => void>();
  const cachedListeners = new Set<() => void>();
  const transferSizes = createCachedTransferSizeReader();
  // Learned from the first download whose protocol the browser reports; the host does not change.
  let isMultiplexedHost: boolean | undefined;

  const find = (input: string) => {
    const url = new URL(input, scope);
    url.hash = "";
    url.searchParams.delete("sha256");
    return byUrl.get(url.href);
  };

  const openCacheWithKeys = async () => {
    const cache = await caches.open(cacheName);
    return { cache, keys: new Set((await cache.keys()).map((request) => request.url)) };
  };

  const state = async (): Promise<DeferredState> => {
    const required = await requiredFiles();
    const { cache, keys } = await openCacheWithKeys();
    const result = {
      cachedBytes: 0,
      cachedFiles: 0,
      totalBytes: 0,
      totalFiles: required.length,
      transferredBytes: 0,
      transferBytesIncomplete: false,
    };
    const measurements: Array<Promise<void>> = [];
    for (const file of required) {
      result.totalBytes += installWeight(file) ?? 0;
      if (!keys.has(file.key)) {
        result.cachedBytes += installCredit(file, inFlight.get(file.key)?.loadedBytes ?? 0);
        continue;
      }
      result.cachedBytes += installWeight(file) ?? 0;
      result.cachedFiles += 1;
      measurements.push(
        transferSizes.read(cache, file.key, file.sizeBytes).then((size) => {
          if (size === null) result.transferBytesIncomplete = true;
          else result.transferredBytes += size;
        }),
      );
    }
    await Promise.all(measurements);
    return result;
  };

  // Cheap completeness probe: every required file has a stored entry (no size measurements).
  const isComplete = async () => {
    const required = await requiredFiles();
    const { keys } = await openCacheWithKeys();
    return required.every((file) => keys.has(file.key));
  };

  /** The exact entries this build needs. A stored answer about them cannot match another build. */
  const requiredKeys = async () => (await requiredFiles()).map((file) => file.key);

  const match = async (url: string) => {
    const file = find(url);
    if (!file) return undefined;
    return (await caches.open(cacheName)).match(file.key);
  };

  const notifyCached = (key: string, byteLength: number) => {
    for (const listener of progressListeners) listener(key, byteLength);
    for (const listener of cachedListeners) listener();
  };

  /** Caches `response` as `file` and reports it. Returns false when the offline copy was turned off or reset. */
  const storeFile = async (
    cache: Cache,
    file: (typeof files)[number],
    { response, byteLength, generation }: { response: Response; byteLength: number; generation: number | undefined },
  ) => {
    const write = () => cacheWithDownloadLog(cache, file.key, response, log);
    if (!policy) await write();
    else if (!(await policy.write(write, generation))) return false;
    transferSizes.forget(file.key);
    notifyCached(file.key, file.sizeBytes ?? byteLength);
    return true;
  };

  const isCurrent = async (generation: number | undefined) =>
    !policy || (generation === policy.token() && (await policy.isEnabled()));

  const downloadAndStore = async (
    file: (typeof files)[number],
    { cache, entry, generation }: { cache: Cache; entry: InFlight; generation: number | undefined },
  ): Promise<ObtainedFile> => {
    const downloaded = await download(createDownloadRequest(file));
    if (!downloaded.ok) throw new Error(`Offline app download failed with HTTP ${downloaded.status}: ${file.url}`);
    const buffer = await readWithByteProgress(downloaded, (delta) => {
      if (policy && generation !== policy.token()) return;
      entry.loadedBytes += delta;
      for (const listener of entry.listeners) listener(delta);
      for (const listener of progressListeners) listener(file.key, entry.loadedBytes);
    });
    isMultiplexedHost ??= isMultiplexedResponse(file.downloadUrl);
    const response = bufferedResponse(downloaded, buffer, encodedSizeOf(file.downloadUrl));
    if (selectEntries && !(await requiredFiles()).some((required) => required.key === file.key)) return { response };
    let storageError: unknown;
    await writeIfRoom(
      () => storeFile(cache, file, { response: response.clone(), byteLength: buffer.byteLength, generation }),
      (error) => {
        storageError = error;
      },
    );
    return { response, storageError };
  };

  /** The file's running download, or a new one when none is running. `onBytes` receives its progress. */
  const joinDownload = (
    file: (typeof files)[number],
    { cache, generation, onBytes }: { cache: Cache; generation: number | undefined; onBytes?: (delta: number) => void },
  ): InFlight => {
    const running = inFlight.get(file.key);
    if (running) {
      // Credit what already arrived so the joiner's progress starts where the download is.
      if (onBytes) {
        running.listeners.add(onBytes);
        if (running.loadedBytes > 0) onBytes(running.loadedBytes);
      }
      return running;
    }
    const entry: InFlight = {
      listeners: new Set(onBytes ? [onBytes] : []),
      loadedBytes: 0,
      promise: Promise.resolve().then(() => downloadAndStore(file, { cache, entry, generation })),
    };
    inFlight.set(file.key, entry);
    return entry;
  };

  const settleDownload = async (key: string, pending: InFlight): Promise<ObtainedFile> => {
    try {
      const { response, storageError } = await pending.promise;
      return { response: response.clone(), storageError };
    } finally {
      if (inFlight.get(key) === pending) inFlight.delete(key);
    }
  };

  /** Gets a file from the cache or the network. `storageError` is set when full storage kept the download from being cached. */
  const obtain = async (
    url: string,
    { onBytes, backgroundGeneration }: { onBytes?: (delta: number) => void; backgroundGeneration?: number } = {},
  ): Promise<ObtainedFile> => {
    const file = find(url);
    if (!file) throw new Error(`Unknown offline app file: ${url}`);
    if (backgroundGeneration !== undefined && !(await isCurrent(backgroundGeneration)))
      return { response: Response.error() };
    if (policy && !(await policy.isEnabled())) {
      return { response: await download(createDownloadRequest(file)) };
    }
    const generation = policy?.token();
    const cache = await caches.open(cacheName);
    const cached = await cache.match(file.key);
    if (cached) {
      notifyCached(file.key, file.sizeBytes ?? 0);
      return { response: cached };
    }
    if (backgroundGeneration !== undefined && !(await isCurrent(backgroundGeneration)))
      return { response: Response.error() };
    return settleDownload(file.key, joinDownload(file, { cache, generation, onBytes }));
  };

  const serve = async (url: string, onBytes?: (delta: number) => void): Promise<Response> =>
    (await obtain(url, { onBytes })).response;

  /** Downloads the `packUrl` file once and stores the pages among `missing` that it holds. Stops early like {@link downloadBatch}. */
  const storePackedPages = async (
    packUrl: string,
    missing: readonly (typeof files)[number][],
    { generation, shouldContinue }: { generation: number | undefined; shouldContinue: () => boolean },
  ) => {
    const pack = await download(new Request(new URL(packUrl, scope)));
    if (!pack.ok) throw new Error(`Offline page pack download failed with HTTP ${pack.status}: ${packUrl}`);
    const htmlByUrl = (await pack.json()) as Record<string, unknown>;
    const source = new Response(null, { headers: packedPageHeaders(pack) });
    const cache = await caches.open(cacheName);
    const encoder = new TextEncoder();
    for (const page of missing.filter((file) => file.pack === packUrl)) {
      if (!shouldContinue()) return;
      const html = htmlByUrl[page.entryUrl];
      if (typeof html !== "string") throw new Error(`Offline page pack ${packUrl} has no page ${page.entryUrl}`);
      const body = encoder.encode(html);
      const response = bufferedResponse(source, body.buffer, page.transferSizeBytes);
      if (!(await storeFile(cache, page, { response, byteLength: body.byteLength, generation }))) return;
    }
  };

  /**
   * Downloads `batch` in order, several files at a time. Stops at the first failure, when
   * `shouldContinue` turns false, or when the offline copy is turned off or reset.
   * Throws the first failure.
   */
  const downloadBatch = async (
    batch: readonly (typeof files)[number][],
    generation: number | undefined,
    shouldContinue: () => boolean,
  ) => {
    let next = 0;
    let failed = false;
    const downloadFile = async (file: (typeof files)[number]) => {
      try {
        const { storageError } = await obtain(file.url, { backgroundGeneration: generation });
        if (storageError) throw storageError;
      } catch (error) {
        failed = true;
        throw error;
      }
    };
    const run = async () => {
      while (!failed && shouldContinue() && (await isCurrent(generation))) {
        const file = batch[next++];
        if (!file) return;
        await downloadFile(file);
      }
    };
    const concurrency = isMultiplexedHost ? MULTIPLEXED_DOWNLOAD_CONCURRENCY : HTTP1_DOWNLOAD_CONCURRENCY;
    const results = await Promise.allSettled(Array.from({ length: concurrency }, run));
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
    }
  };

  /** Downloads one round of `missing`: the pages of one pack, or else a batch of single files. */
  const downloadRound = async (
    missing: readonly (typeof files)[number][],
    generation: number | undefined,
    shouldContinue: () => boolean,
  ) => {
    const packUrl = missing.find((file) => file.pack)?.pack;
    if (packUrl) return storePackedPages(packUrl, missing, { generation, shouldContinue });
    const started = missing.filter((file) => inFlight.has(file.key));
    const batch = takeDownloadBatch([...started, ...missing.filter((file) => !inFlight.has(file.key))], {
      byteBudget: roundSmallFileBytes,
      minFiles: BATCH_FILE_LIMIT,
      // A round's length is download time, so the budget counts what is downloaded.
      sizeOf: installWeight,
    });
    await downloadBatch(batch, generation, shouldContinue);
  };

  // A pump MUST observe all downloads, including app requests that start after its batch selection.
  const runNextBatch = async (
    onProgress?: (cachedBytes: number) => void,
    onCached?: () => void,
    shouldContinue = () => true,
  ) => {
    if (policy && !(await policy.isEnabled())) return false;
    const required = await requiredFiles();
    const generation = policy?.token();
    let cachedKeys: Set<string> | undefined;
    const loaded = new Map([...inFlight].map(([key, pending]) => [key, pending.loadedBytes]));
    const report = () => {
      const keys = cachedKeys;
      if (!(keys && onProgress)) return;
      const cachedBytes = required.reduce(
        (sum, file) =>
          sum + (keys.has(file.key) ? (installWeight(file) ?? 0) : installCredit(file, loaded.get(file.key) ?? 0)),
        0,
      );
      onProgress(cachedBytes);
    };
    // The listener MUST retain arrivals while the starting cache snapshot is pending.
    const onBytes = (key: string, loadedBytes: number) => {
      loaded.set(key, loadedBytes);
      report();
    };
    if (onProgress) progressListeners.add(onBytes);
    if (onCached) cachedListeners.add(onCached);
    try {
      const { keys } = await openCacheWithKeys();
      cachedKeys = keys;
      const missing = required.filter((file) => !keys.has(file.key));
      if (missing.length > 0) report();
      await downloadRound(missing, generation, shouldContinue);
      return missing.length > 0;
    } finally {
      if (onProgress) progressListeners.delete(onBytes);
      if (onCached) cachedListeners.delete(onCached);
    }
  };

  const migrate = async (sourceCacheName: string) => {
    if (policy && !(await policy.isEnabled())) return;
    const generation = policy?.token();
    const [source, destination] = await Promise.all([caches.open(sourceCacheName), caches.open(cacheName)]);
    const store = (key: string, response: Response) => {
      const write = () => destination.put(key, response);
      return policy ? policy.write(write, generation) : write();
    };
    for (const file of await requiredFiles()) {
      if (await destination.match(file.key)) continue;
      const cached = await source.match(file.key);
      if (cached) await store(file.key, cached);
    }
  };

  const cleanup = async () => {
    await Promise.allSettled([...inFlight.values()].map((pending) => pending.promise));
    const cache = await caches.open(cacheName);
    const expected = new Set((await requiredFiles()).map((file) => file.key));
    await Promise.all(
      (await cache.keys()).filter((request) => !expected.has(request.url)).map((request) => cache.delete(request)),
    );
  };

  const reset = () => {
    inFlight.clear();
    transferSizes.clear();
  };

  const setSizes = (sizes: ReadonlyMap<string, InstallWeighted>) => {
    for (const file of files) {
      const size = sizes.get(new URL(file.url).pathname);
      file.sizeBytes ??= size?.sizeBytes;
      file.transferSizeBytes ??= size?.transferSizeBytes;
    }
  };

  return {
    cleanup,
    has: (url: string) => Boolean(find(url)),
    isComplete,
    match,
    migrate,
    requiredKeys,
    reset,
    runNextBatch,
    serve,
    setSizes,
    state,
  };
};

export { createDeferredPrecache };
