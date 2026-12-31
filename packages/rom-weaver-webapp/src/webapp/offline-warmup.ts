/**
 * The service worker caches EmulatorJS assets and required or selected identify groups in page-paced batches.
 * Progress comes from cached files and unit markers so completed downloads survive worker restarts.
 */
import { createOfflineInstallProgressTracker, type OfflineInstallTail } from "./pwa/offline-install-percent.ts";
import { createCoalescedRefresh, createOfflineProgressReporter } from "./pwa/offline-progress-reporter.ts";

import {
  bufferedResponse,
  createCachedTransferSizeReader,
  ENCODED_SIZE_HEADER,
  encodedSizeOf,
  headerBytes,
  readWithByteProgress,
} from "./pwa/response-encoded-size.ts";
import { cacheWithDownloadLog } from "./pwa/offline-download-log.ts";
import { type OfflineCopyPolicy, writeIfRoom } from "./pwa/offline-copy-policy.ts";
import { ROUND_SMALL_FILE_BYTES, takeDownloadBatch } from "./pwa/download-batch.ts";
import { installWeight, weightedByteProgress } from "./pwa/install-weight.ts";

type IdentifyOptionalPack = { sha256: string; sizeBytes?: number; transferSizeBytes?: number; url: string };

type IdentifyOptionalPackGroup = {
  id: string;
  label: string;
  packs: IdentifyOptionalPack[];
  /** Always kept offline: part of the base set, so settings never offers it. */
  required?: boolean;
};

type WarmupUnit =
  | { kind: "emulatorjs-file"; path: string; sha256?: string; sizeBytes: number; transferSizeBytes?: number }
  | { kind: "identify-group"; group: IdentifyOptionalPackGroup };

type WarmupBumpTarget = { kind: "emulatorjs" } | { kind: "identify-groups"; groupIds: string[] };

type OfflineReadyState = {
  cachedBytes: number;
  /** Deferred app bytes included in cachedBytes, including active downloads. */
  deferredCachedBytes?: number;
  /** Files already cached, counting EmulatorJS files and identify packs individually. */
  cachedFiles: number;
  fileTail?: OfflineInstallTail;
  pendingUnits: number;
  ready: boolean;
  totalBytes: number;
  totalFiles: number;
  transferredBytes?: number;
  transferBytesIncomplete?: boolean;
};

/**
 * An optional pack group as settings shows it. The page side mirrors this shape
 * as IdentifyPackGroupState (platform/browser/identify-packs.ts) - the two are
 * separate bundles, so the reply is re-typed there rather than imported.
 */
type IdentifyGroupState = {
  id: string;
  installed: boolean;
  label: string;
  packs: number;
  sizeBytes: number;
  wanted: boolean;
};

type OfflineCachedFile = {
  cache: string;
  /**
   * Transfer (encoded) size from the stored Content-Length header; null when
   * the header is absent. Equals sizeBytes for responses served unencoded.
   */
  compressedBytes: number | null;
  /** Stored (decoded) body size; null when the body cannot be read (opaque response). */
  sizeBytes: number | null;
  url: string;
};

/** Human-facing description of the unit a progress event is about. */
type WarmupDetail = { kind: "emulatorjs" | "identify-group"; name: string } | null;

type WarmupProgress = OfflineReadyState & {
  detail: WarmupDetail;
  unit: string | null;
  /** Files' worth of the in-flight batch not yet in `cachedFiles`; see {@link offlineInstallPercent}. */
  partialFiles?: number;
  /** Bytes of the in-flight unit downloaded so far; null outside a download. */
  unitLoadedBytes: number | null;
  /** Expected size of the in-flight unit; null outside a download. */
  unitTotalBytes: number | null;
};

type EmulatorJsManifest = {
  version: string;
  files: Array<{ path: string; sha256?: string; sizeBytes: number; transferSizeBytes?: number }>;
};

type WarmupFetcher = (request: Request | string, init?: RequestInit) => Promise<Response>;

type OfflineWarmupOptions = {
  emulatorJsCacheName: string;
  /** Expected per-file SHA-256 digests from emulatorjs.lock.json, keyed by relative path under emulatorjs/data/. */
  emulatorJsFiles?: Readonly<Record<string, string>>;
  emulatorJsVersion: string;
  /** Low-priority fetch for background warm-up units. */
  fetchForWarmup: WarmupFetcher;
  /** Normal-priority fetch for downloads a user is actively waiting on. Defaults to fetchForWarmup. */
  fetchForInteractive?: WarmupFetcher;
  identifyOptionalCacheName: string;
  identifyOptionalGroups: IdentifyOptionalPackGroup[];
  /** Cache that keeps the install's progress start across worker restarts. */
  installStartCacheName: string;
  /** This build's precache version, so a start stored by another build is not used. */
  precacheVersion: string;
  log: (message: string, details?: Record<string, unknown>) => void;
  policy?: OfflineCopyPolicy;
  /**
   * Bytes and entries of the app's own precache, and how much of it is stored.
   * Counted into every readout so the install reports one total across both
   * stages. Omitted (or failing) leaves the precache out of the totals.
   */
  precacheState?: () => Promise<
    Pick<
      OfflineReadyState,
      | "cachedBytes"
      | "deferredCachedBytes"
      | "cachedFiles"
      | "totalBytes"
      | "totalFiles"
      | "transferredBytes"
      | "transferBytesIncomplete"
    >
  >;
  scope: string;
  /** EmulatorJS files one pump downloads concurrently. Default {@link EMULATORJS_BATCH_SIZE}. */
  emulatorJsBatchSize?: number;
  /** Bytes a pump may grow to by taking files past `emulatorJsBatchSize`; see {@link ROUND_SMALL_FILE_BYTES}. */
  roundSmallFileBytes?: number;
};

type OfflineWarmup = {
  bumpPriority: (target: WarmupBumpTarget) => void;
  getCachedFiles: (onFileMeasured?: () => void) => Promise<OfflineCachedFile[]>;
  getIdentifyGroupState: () => Promise<IdentifyGroupState[]>;
  getReadyState: () => Promise<OfflineReadyState>;
  installIdentifyGroup: (groupId: string) => Promise<{ id: string; installed: true; label: string; packs: number }>;
  /** Delete packs and group markers that this build's pack table does not list. */
  removeOutdatedIdentifyPacks: () => Promise<void>;
  /** onInterim streams progress; identifyGroupIds limits data-saver pumps to those queued groups. */
  runNextUnit: (onInterim?: (progress: WarmupProgress) => void, identifyGroupIds?: string[]) => Promise<WarmupProgress>;
  serveOptionalIdentifyPack: (request: Request) => Promise<Response>;
  setIdentifyGroupWanted: (groupId: string, wanted: boolean) => Promise<IdentifyGroupState[]>;
  reset: () => void;
  /** This install's progress tracker; see {@link createOfflineInstallProgressTracker}. */
  installProgress: ReturnType<typeof createOfflineInstallProgressTracker>;
};

// EmulatorJS downloads one pump runs at once. A pump holds at least this many
// files, plus more while the pump stays within ROUND_SMALL_FILE_BYTES. Identify groups stay
// sequential because their installer limits itself to one pack connection at a time.
const EMULATORJS_BATCH_SIZE = 6;
// A group install stops after this many failed packs, so a systemic failure (every pack rejected)
// does not re-download the whole group on each retry.
const MAX_GROUP_PACK_FAILURES = 3;

const EMULATORJS_COMPLETE_MARKER_PATH = "/__rom-weaver-emulatorjs-complete__";
const EMULATORJS_SHA256_HEADER = "x-rom-weaver-emulatorjs-sha256";
const INSTALL_START_PATH = "/__rom-weaver-install-start__";

/** Revision token for the full EmulatorJS asset set. It changes when the version or any locked
 * file digest changes. It is stored in a response header, so it MUST NOT contain line breaks. */
const emulatorJsRevisionOf = (version: string, files?: Readonly<Record<string, string>>): string => {
  const entries = files ? Object.entries(files).sort(([left], [right]) => left.localeCompare(right)) : [];
  if (entries.length === 0) return version;
  return [version, ...entries.map(([path, sha256]) => `${path}:${sha256}`)].join(" ");
};

/** Stamp a response with the locked EmulatorJS SHA-256. That lets activation and fetches detect per-file updates. */
const withEmulatorJsSha256 = (response: Response, sha256: string | undefined): Response => {
  if (!sha256 || response.status === 0) return response;
  const headers = new Headers(response.headers);
  headers.set(EMULATORJS_SHA256_HEADER, sha256);
  return new Response(response.body, { headers, status: response.status, statusText: response.statusText });
};

const optionalGroupMarkerUrl = (scope: string, groupId: string) =>
  new URL(`/__rom-weaver-identify-group__/${groupId}`, scope).href;

// Optional groups are opt-in: the background warm-up downloads only the groups
// the user has ticked in settings. An unticked group still serves any single
// pack an identify run asks for (see serveOptionalIdentifyPack), so nothing
// stops working - it just is not held offline.
const optionalGroupsWantedUrl = (scope: string) => new URL("/__rom-weaver-identify-wanted__", scope).href;

const optionalGroupRevision = (group: IdentifyOptionalPackGroup) =>
  group.packs.map((pack) => `${pack.url}:${pack.sha256}`).join("\n");

/** Like `Promise.allSettled(items.map(run))`, with at most `limit` runs at once. */
const settleWithConcurrency = async <T>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<PromiseSettledResult<void>[]> => {
  const results: PromiseSettledResult<void>[] = [];
  const pending = [...items.entries()];
  const runNext = async () => {
    for (let next = pending.shift(); next; next = pending.shift()) {
      const [index, item] = next;
      try {
        await run(item);
        results[index] = { status: "fulfilled", value: undefined };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, limit) }, runNext));
  return results;
};

const sha256HexOf = async (bytes: ArrayBuffer) => {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

const matchesSha256 = async (response: Response, expected: string) =>
  (await sha256HexOf(await response.arrayBuffer())) === expected;

const assertLockedSha256 = async (bytes: ArrayBuffer, expected: string | undefined, path: string) => {
  if (expected && (await sha256HexOf(bytes)) !== expected) {
    throw new Error(`EmulatorJS warm-up download does not match the locked SHA-256: ${path}`);
  }
};

/**
 * Transfer and stored sizes of one cached entry. The stamped measurement wins,
 * then Content-Length; failing both, a response with no Content-Encoding was
 * transferred exactly as it is stored, so its stored size is also its transfer
 * size. Only a compressed entry that nothing measured is left unknown.
 */
const measureCachedResponse = async (response: Response) => {
  let sizeBytes: number | null = null;
  try {
    sizeBytes = (await response.arrayBuffer()).byteLength;
  } catch {
    // Opaque or unreadable body: report the file without a decoded size.
  }
  const identityBytes = response.headers.has("content-encoding") ? null : sizeBytes;
  const compressedBytes =
    headerBytes(response, ENCODED_SIZE_HEADER) ?? headerBytes(response, "content-length") ?? identityBytes;
  return { compressedBytes, sizeBytes };
};

const cachedRequestUrls = async (cache: Cache) => new Set((await cache.keys()).map((request) => request.url));

/** Fetch one pack, verify its SHA-256, and return the request/response pair ready to cache. */
const fetchVerifiedPack = async (
  pack: IdentifyOptionalPack,
  scope: string,
  fetcher: WarmupFetcher,
  onBytes?: (delta: number) => void,
  log: (message: string, details?: Record<string, unknown>) => void = () => undefined,
) => {
  const request = new Request(new URL(pack.url, scope));
  const response = await fetcher(request);
  if (!response.ok) {
    throw new Error(`ROM identify pack download failed with HTTP ${response.status}: ${pack.url}`);
  }
  const buffer = await readWithByteProgress(response, weightedByteProgress(pack, onBytes));
  const verifyStartedAt = performance.now();
  const actualSha256 = await sha256HexOf(buffer);
  log("identify pack checksum complete", {
    url: new URL(request.url).pathname,
    elapsedMs: Math.round(performance.now() - verifyStartedAt),
    decodedByteCount: buffer.byteLength,
    matched: actualSha256 === pack.sha256,
  });
  // The digests go in the message because this error is only ever seen through
  // a caller's log line: expected != actual means this worker's baked pack
  // table is a different data revision than the bytes the origin now serves.
  if (actualSha256 !== pack.sha256) {
    throw new Error(
      `ROM identify pack checksum failed: ${pack.url}: expected ${pack.sha256}, got ${actualSha256} (${buffer.byteLength} bytes)`,
    );
  }
  return { request, response: bufferedResponse(response, buffer, encodedSizeOf(request.url)) };
};

/** Relative path with no empty, ".", or ".." segments and no backslashes or leading slash. */
const isSafeAssetPath = (value: unknown): value is string => {
  if (typeof value !== "string" || !value || value.startsWith("/") || value.includes("\\")) return false;
  return value.split("/").every((segment) => segment && segment !== "." && segment !== "..");
};

/** Validate the fetched manifest so a malformed entry cannot poison URLs or byte totals. */
const parseEmulatorJsManifest = (value: unknown): EmulatorJsManifest => {
  const record = value as { files?: unknown; version?: unknown } | null;
  if (!record || typeof record.version !== "string" || !Array.isArray(record.files)) {
    throw new Error("EmulatorJS manifest is invalid");
  }
  const paths = new Set<string>();
  const isValidSize = (size: unknown): size is number =>
    typeof size === "number" && Number.isSafeInteger(size) && size >= 0;
  const files = record.files.map((entry) => {
    const file = (entry ?? {}) as {
      path?: unknown;
      sha256?: unknown;
      sizeBytes?: unknown;
      transferSizeBytes?: unknown;
    };
    if (!(isSafeAssetPath(file.path) && isValidSize(file.sizeBytes)) || paths.has(file.path)) {
      throw new Error("EmulatorJS manifest contains an invalid file");
    }
    paths.add(file.path);
    // A bad download size only costs the weighting: the stored size stands in for it.
    return {
      path: file.path,
      ...(typeof file.sha256 === "string" && file.sha256 ? { sha256: file.sha256 } : {}),
      sizeBytes: file.sizeBytes,
      ...(isValidSize(file.transferSizeBytes) ? { transferSizeBytes: file.transferSizeBytes } : {}),
    };
  });
  return { files, version: record.version };
};

const createOfflineWarmup = ({
  emulatorJsCacheName,
  emulatorJsFiles,
  emulatorJsVersion,
  fetchForWarmup,
  fetchForInteractive = fetchForWarmup,
  identifyOptionalCacheName,
  identifyOptionalGroups,
  installStartCacheName,
  log,
  policy,
  precacheState,
  precacheVersion,
  scope,
  emulatorJsBatchSize = EMULATORJS_BATCH_SIZE,
  roundSmallFileBytes = ROUND_SMALL_FILE_BYTES,
}: OfflineWarmupOptions): OfflineWarmup => {
  const emulatorJsManifestUrl = new URL("emulatorjs/manifest.json", scope).href;
  const emulatorJsMarkerUrl = new URL(EMULATORJS_COMPLETE_MARKER_PATH, scope).href;
  const emulatorJsRevision = emulatorJsRevisionOf(emulatorJsVersion, emulatorJsFiles);
  const emulatorJsAssetUrl = (path: string) =>
    new URL(`emulatorjs/data/${path.split("/").map(encodeURIComponent).join("/")}`, scope).href;
  const expectedEmulatorJsSha256 = (path: string, manifestSha256?: string) => emulatorJsFiles?.[path] ?? manifestSha256;
  const isStoredManifestCurrent = (manifest: EmulatorJsManifest, stored: Response) => {
    if (manifest.version !== emulatorJsVersion) return false;
    if (!emulatorJsFiles || Object.keys(emulatorJsFiles).length === 0) return true;
    const storedRevision = stored.headers.get(EMULATORJS_SHA256_HEADER);
    if (storedRevision) return storedRevision === emulatorJsRevision;
    const manifestMap = Object.fromEntries(
      manifest.files.filter((file) => file.sha256).map((file) => [file.path, file.sha256 as string]),
    );
    return emulatorJsRevisionOf(manifest.version, manifestMap) === emulatorJsRevision;
  };

  let manifestPromise: Promise<EmulatorJsManifest> | null = null;
  // Queue of incomplete units in download order. Rebuilt from cache contents
  // after a worker restart; bumps reorder it in place.
  let queue: WarmupUnit[] | null = null;
  let queuePromise: Promise<WarmupUnit[]> | null = null;
  let queueGeneration = 0;
  const transferSizes = createCachedTransferSizeReader();
  // Packs that failed this worker's last attempt go last, so failures that persist cannot use up a
  // group attempt's failure budget before the packs behind them are tried.
  const failedPackUrls = new Set<string>();

  /** Whether offline copies are still enabled and no reset or disable happened since `generation`. */
  const isCurrentGeneration = async (generation: number | undefined) =>
    !policy || (generation === policy.token() && (await policy.isEnabled()));

  /** Runs a cache write. Returns false when the offline copy was turned off or reset since `generation`. */
  const writeForGeneration = async (write: () => Promise<unknown>, generation: number | undefined) => {
    if (policy) return policy.write(write, generation);
    await write();
    return true;
  };

  const readCurrentStoredManifest = async (cache: Cache): Promise<EmulatorJsManifest | null> => {
    const stored = await cache.match(emulatorJsManifestUrl);
    if (!stored) return null;
    const manifest = parseEmulatorJsManifest(await stored.json());
    return isStoredManifestCurrent(manifest, stored) ? manifest : null;
  };

  const resolveEmulatorJsManifest = async (): Promise<EmulatorJsManifest> => {
    const cache = await caches.open(emulatorJsCacheName);
    const current = await readCurrentStoredManifest(cache);
    if (current) return current;
    if (policy && !(await policy.isEnabled())) throw new Error("Offline copy is disabled");
    const generation = policy?.token();
    const response = await fetchForWarmup(emulatorJsManifestUrl);
    if (!response.ok) throw new Error(`EmulatorJS manifest request failed with HTTP ${response.status}`);
    const manifest = parseEmulatorJsManifest(await response.json());
    if (manifest.version !== emulatorJsVersion)
      throw new Error("EmulatorJS manifest version does not match this worker");
    const manifestResponse = withEmulatorJsSha256(Response.json(manifest), emulatorJsRevision);
    await writeForGeneration(() => cache.put(emulatorJsManifestUrl, manifestResponse), generation);
    return manifest;
  };

  const loadEmulatorJsManifest = (): Promise<EmulatorJsManifest> => {
    if (!manifestPromise) {
      const pending = resolveEmulatorJsManifest();
      const tracked = pending.catch((error) => {
        if (manifestPromise === tracked) manifestPromise = null;
        throw error;
      });
      manifestPromise = tracked;
    }
    return manifestPromise;
  };

  const isGroupInstalled = async (cache: Cache, group: IdentifyOptionalPackGroup) =>
    (await (await cache.match(optionalGroupMarkerUrl(scope, group.id)))?.text()) === optionalGroupRevision(group);

  const wantedUrl = optionalGroupsWantedUrl(scope);

  const isGroupWanted = (group: IdentifyOptionalPackGroup, wanted: ReadonlySet<string>) =>
    group.required === true || wanted.has(group.id);

  /** Store selected group ids in the cache so they survive worker restarts. Seed
   * a missing preference from installed groups so existing offline data remains selected. */
  // getReadyState reads this on every throttled progress update, so cache it in this worker until a write replaces it.
  let wantedPromise: Promise<Set<string>> | null = null;

  const readWantedGroupIds = (cache: Cache, installedGroups?: boolean[]): Promise<Set<string>> => {
    if (!wantedPromise) {
      wantedPromise = loadWantedGroupIds(cache, installedGroups).catch((error) => {
        wantedPromise = null;
        throw error;
      });
    }
    return wantedPromise;
  };

  /** `installedGroups` lets a caller that already checked the markers skip re-reading them. */
  const loadWantedGroupIds = async (cache: Cache, installedGroups?: boolean[]): Promise<Set<string>> => {
    const stored = await cache.match(wantedUrl);
    if (stored) {
      try {
        const parsed: unknown = await stored.json();
        if (Array.isArray(parsed)) return new Set(parsed.filter((id): id is string => typeof id === "string"));
      } catch {
        // A corrupt list is replaced by the seed below rather than failing the pump.
      }
    }
    const installed =
      installedGroups ?? (await Promise.all(identifyOptionalGroups.map((group) => isGroupInstalled(cache, group))));
    const seeded = identifyOptionalGroups.filter((_, index) => installed[index]).map((group) => group.id);
    await writeWantedGroupIds(cache, new Set(seeded));
    return new Set(seeded);
  };

  const writeWantedGroupIds = async (cache: Cache, wanted: Set<string>) => {
    await cache.put(
      wantedUrl,
      new Response(JSON.stringify([...wanted]), { headers: { "content-type": "application/json" } }),
    );
    wantedPromise = Promise.resolve(new Set(wanted));
  };

  /** Remove a group's packs and its completion marker. */
  const removeGroupFromCache = async (cache: Cache, group: IdentifyOptionalPackGroup) => {
    await Promise.all(
      group.packs.map((pack) => {
        const url = new URL(pack.url, scope).href;
        transferSizes.forget(url);
        return cache.delete(url);
      }),
    );
    await cache.delete(optionalGroupMarkerUrl(scope, group.id));
  };

  // A pack URL holds its checksum. A changed pack is cached beside the one it replaces.
  const removeOutdatedIdentifyPacks = async () => {
    const cache = await caches.open(identifyOptionalCacheName);
    const listed = new Set([wantedUrl]);
    for (const group of identifyOptionalGroups) {
      listed.add(optionalGroupMarkerUrl(scope, group.id));
      for (const pack of group.packs) listed.add(new URL(pack.url, scope).href);
    }
    const outdated = [...(await cachedRequestUrls(cache))].filter((url) => !listed.has(url));
    await Promise.all(outdated.map((url) => cache.delete(url)));
    if (outdated.length > 0) log("removed outdated identify packs", { removed: outdated.length });
  };

  const isEmulatorJsComplete = async (cache: Cache) =>
    (await (await cache.match(emulatorJsMarkerUrl))?.text()) === emulatorJsRevision;

  /** Size and count of the emulatorjs manifest files already in the cache. */
  const cachedEmulatorJsState = (cachedUrls: ReadonlySet<string>, manifest: EmulatorJsManifest) => {
    let bytes = 0;
    let files = 0;
    for (const file of manifest.files) {
      if (cachedUrls.has(emulatorJsAssetUrl(file.path))) {
        bytes += installWeight(file) ?? 0;
        files += 1;
      }
    }
    return { bytes, files };
  };

  /** Size and count of a not-yet-installed group's packs already in the cache. */
  const cachedGroupState = (cachedUrls: ReadonlySet<string>, group: IdentifyOptionalPackGroup) => {
    let bytes = 0;
    let files = 0;
    for (const pack of group.packs) {
      if (cachedUrls.has(new URL(pack.url, scope).href)) {
        bytes += installWeight(pack) ?? 0;
        files += 1;
      }
    }
    return { bytes, files };
  };

  /** Stored size of a group, for the settings list. */
  const groupBytes = (group: IdentifyOptionalPackGroup) =>
    group.packs.reduce((sum, pack) => sum + (pack.sizeBytes || 0), 0);

  /** Install progress weight of a group: what its packs cost to download. */
  const groupInstallBytes = (group: IdentifyOptionalPackGroup) =>
    group.packs.reduce((sum, pack) => sum + (installWeight(pack) ?? 0), 0);

  const missingEmulatorJsUnits = async (cache: Cache): Promise<WarmupUnit[]> => {
    const [manifest, cachedUrls] = await Promise.all([loadEmulatorJsManifest(), cachedRequestUrls(cache)]);
    return manifest.files
      .filter((file) => !cachedUrls.has(emulatorJsAssetUrl(file.path)))
      .map((file) => ({
        kind: "emulatorjs-file",
        path: file.path,
        sha256: expectedEmulatorJsSha256(file.path, file.sha256),
        sizeBytes: file.sizeBytes,
        transferSizeBytes: file.transferSizeBytes,
      }));
  };

  const buildQueue = async (): Promise<WarmupUnit[]> => {
    if (policy && !(await policy.isEnabled())) return [];
    const units: WarmupUnit[] = [];
    const [emulatorJsCache, identifyCache] = await Promise.all([
      caches.open(emulatorJsCacheName),
      caches.open(identifyOptionalCacheName),
    ]);
    const [emulatorJsReady, installedGroups] = await Promise.all([
      isEmulatorJsComplete(emulatorJsCache),
      Promise.all(identifyOptionalGroups.map((group) => isGroupInstalled(identifyCache, group))),
    ]);
    // Identify data serves file drops, so it goes before the emulator files; both still download automatically.
    const wanted = await readWantedGroupIds(identifyCache, installedGroups);
    for (const [index, group] of identifyOptionalGroups.entries()) {
      if (!installedGroups[index] && isGroupWanted(group, wanted)) units.push({ kind: "identify-group", group });
    }
    // Runtime requests can cache every file before this marker exists. An empty pump writes the marker.
    if (!emulatorJsReady) units.push(...(await missingEmulatorJsUnits(emulatorJsCache)));
    return units;
  };

  const getQueue = (): Promise<WarmupUnit[]> => {
    if (queue) return Promise.resolve(queue);
    if (!queuePromise) {
      const generation = queueGeneration;
      queuePromise = buildQueue()
        .then((units) => {
          if (generation !== queueGeneration) return [];
          queue = units;
          queuePromise = null;
          return queue;
        })
        .catch((error) => {
          if (generation === queueGeneration) queuePromise = null;
          throw error;
        });
    }
    return queuePromise;
  };

  const installProgress = createOfflineInstallProgressTracker({
    cacheName: installStartCacheName,
    log,
    startUrl: new URL(`${INSTALL_START_PATH}?build=${encodeURIComponent(precacheVersion)}`, scope).href,
  });

  const createReadyTally = () => ({
    cachedBytes: 0,
    cachedFiles: 0,
    deferredCachedBytes: undefined as number | undefined,
    pendingUnits: 0,
    totalBytes: 0,
    totalFiles: 0,
    transferBytesIncomplete: false,
    transferMeasurements: [] as Array<Promise<void>>,
    transferredBytes: 0,
  });
  type ReadyTally = ReturnType<typeof createReadyTally>;

  const measureTransfer = (tally: ReadyTally, cache: Cache, url: string, decodedSize?: number) => {
    tally.transferMeasurements.push(
      transferSizes.read(cache, url, decodedSize).then((size) => {
        if (size === null) tally.transferBytesIncomplete = true;
        else tally.transferredBytes += size;
      }),
    );
  };

  const tallyPrecache = async (tally: ReadyTally, readPrecacheState: NonNullable<typeof precacheState>) => {
    try {
      const precache = await readPrecacheState();
      tally.totalBytes += precache.totalBytes;
      tally.cachedBytes += precache.cachedBytes;
      tally.deferredCachedBytes = precache.deferredCachedBytes;
      tally.totalFiles += precache.totalFiles;
      tally.cachedFiles += precache.cachedFiles;
      tally.transferredBytes += precache.transferredBytes ?? 0;
      tally.transferBytesIncomplete ||=
        precache.transferBytesIncomplete === true ||
        (precache.cachedFiles > 0 && precache.transferredBytes === undefined);
      tally.pendingUnits += Math.max(0, precache.totalFiles - precache.cachedFiles);
    } catch (error) {
      tally.pendingUnits += 1;
      tally.transferBytesIncomplete = true;
      // The app's own bytes drop out of the totals; the warm-up share still reports.
      log("precache state unavailable for ready state", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const tallyEmulatorJs = async (
    tally: ReadyTally,
    { cache, cachedUrls, ready }: { cache: Cache; cachedUrls: ReadonlySet<string>; ready: boolean },
  ) => {
    try {
      const manifest = await loadEmulatorJsManifest();
      const manifestBytes = manifest.files.reduce((sum, file) => sum + (installWeight(file) ?? 0), 0);
      for (const file of manifest.files) {
        const url = emulatorJsAssetUrl(file.path);
        if (ready || cachedUrls.has(url)) measureTransfer(tally, cache, url, file.sizeBytes);
      }
      tally.totalBytes += manifestBytes;
      tally.totalFiles += manifest.files.length;
      if (ready) {
        tally.cachedBytes += manifestBytes;
        tally.cachedFiles += manifest.files.length;
      } else {
        const cached = cachedEmulatorJsState(cachedUrls, manifest);
        tally.cachedBytes += cached.bytes;
        tally.cachedFiles += cached.files;
        tally.pendingUnits += manifest.files.length;
        // A missing marker remains pending even when every file is cached. The next pump marks the set ready.
      }
    } catch (error) {
      // Offline with no cached manifest: readiness cannot improve right now.
      // Report not-ready without byte totals for the emulatorjs share.
      tally.transferBytesIncomplete = true;
      if (!ready) tally.pendingUnits += 1;
      log("emulatorjs manifest unavailable for ready state", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const tallyIdentifyGroup = (
    tally: ReadyTally,
    group: IdentifyOptionalPackGroup,
    { cache, cachedUrls, installed }: { cache: Cache; cachedUrls: ReadonlySet<string>; installed: boolean },
  ) => {
    for (const pack of group.packs) {
      const url = new URL(pack.url, scope).href;
      if (installed || cachedUrls.has(url)) measureTransfer(tally, cache, url, pack.sizeBytes);
    }
    tally.totalBytes += groupInstallBytes(group);
    tally.totalFiles += group.packs.length;
    if (installed) {
      tally.cachedBytes += groupInstallBytes(group);
      tally.cachedFiles += group.packs.length;
    } else {
      // Count packs cached by an interrupted install or an on-demand fetch.
      const cached = cachedGroupState(cachedUrls, group);
      tally.cachedBytes += cached.bytes;
      tally.cachedFiles += cached.files;
      tally.pendingUnits += 1;
    }
  };

  const getReadyState = async (): Promise<OfflineReadyState> => {
    const [emulatorJsCache, identifyCache] = await Promise.all([
      caches.open(emulatorJsCacheName),
      caches.open(identifyOptionalCacheName),
    ]);
    const [emulatorJsReady, installedGroups] = await Promise.all([
      isEmulatorJsComplete(emulatorJsCache),
      Promise.all(identifyOptionalGroups.map((group) => isGroupInstalled(identifyCache, group))),
    ]);
    const [cachedEmulatorJsUrls, cachedIdentifyUrls] = await Promise.all([
      cachedRequestUrls(emulatorJsCache),
      cachedRequestUrls(identifyCache),
    ]);
    const tally = createReadyTally();
    if (precacheState) await tallyPrecache(tally, precacheState);
    await tallyEmulatorJs(tally, { cache: emulatorJsCache, cachedUrls: cachedEmulatorJsUrls, ready: emulatorJsReady });
    const wanted = await readWantedGroupIds(identifyCache, installedGroups);
    for (const [index, group] of identifyOptionalGroups.entries()) {
      // Only selected groups count toward offline readiness. On-demand cached packs remain outside these totals.
      if (!isGroupWanted(group, wanted)) continue;
      tallyIdentifyGroup(tally, group, {
        cache: identifyCache,
        cachedUrls: cachedIdentifyUrls,
        installed: installedGroups[index] ?? false,
      });
    }
    const ready = emulatorJsReady && tally.pendingUnits === 0;
    await Promise.all(tally.transferMeasurements);
    return {
      cachedBytes: tally.cachedBytes,
      ...(tally.deferredCachedBytes === undefined ? {} : { deferredCachedBytes: tally.deferredCachedBytes }),
      cachedFiles: tally.cachedFiles,
      pendingUnits: tally.pendingUnits,
      ready,
      totalBytes: tally.totalBytes,
      totalFiles: tally.totalFiles,
      transferredBytes: tally.transferredBytes,
      transferBytesIncomplete: tally.transferBytesIncomplete,
    };
  };

  /**
   * Inventory of every cached file with its sizes. Reads each stored body to
   * measure the decoded size, so the walk is sequential to cap memory and
   * onFileMeasured lets the caller keep its message deadline alive while a
   * large cache set is measured.
   */
  const getCachedFiles = async (onFileMeasured?: () => void): Promise<OfflineCachedFile[]> => {
    const cacheNames = await caches.keys();
    const files: OfflineCachedFile[] = [];
    for (const cacheName of cacheNames) {
      const cache = await caches.open(cacheName);
      const requests = (await cache.keys()).filter(
        (request) => !new URL(request.url).pathname.startsWith("/__rom-weaver-"),
      );
      for (const request of requests) {
        const response = await cache.match(request);
        const sizes = response ? await measureCachedResponse(response) : { compressedBytes: null, sizeBytes: null };
        files.push({ cache: cacheName, ...sizes, url: request.url });
        onFileMeasured?.();
      }
    }
    return files.sort((left, right) => left.url.localeCompare(right.url));
  };

  type GroupInstall = {
    cache: Cache;
    failedPacks: number;
    fetcher: WarmupFetcher;
    firstFailure?: { error: unknown };
    generation: number | undefined;
    group: IdentifyOptionalPackGroup;
    onBytes?: (delta: number) => void;
    onCached?: () => void;
  };

  /** Downloads and verifies one pack. Records a failure on `install` and returns null instead of throwing. */
  const downloadGroupPack = async (install: GroupInstall, pack: IdentifyOptionalPack) => {
    try {
      return await fetchVerifiedPack(pack, scope, install.fetcher, install.onBytes, log);
    } catch (error) {
      log("identify pack failed", {
        error: error instanceof Error ? error.message : String(error),
        group: install.group.id,
        url: pack.url,
      });
      failedPackUrls.add(pack.url);
      install.firstFailure ??= { error };
      install.failedPacks += 1;
      return null;
    }
  };

  /** Caches one pack unless it is already stored. Returns false when the offline copy was turned off or reset. */
  const installGroupPack = async (install: GroupInstall, pack: IdentifyOptionalPack): Promise<boolean> => {
    const { cache, generation, onBytes, onCached } = install;
    if (!(await isCurrentGeneration(generation))) return false;
    if (await cache.match(new URL(pack.url, scope).href)) {
      // Credit cached packs so a resumed group reports continuous progress.
      onBytes?.(installWeight(pack) ?? 0);
      onCached?.();
      return true;
    }
    if (!(await isCurrentGeneration(generation))) return false;
    const verified = await downloadGroupPack(install, pack);
    if (!verified) return true;
    failedPackUrls.delete(pack.url);
    const { request, response } = verified;
    if (!(await writeForGeneration(() => cacheWithDownloadLog(cache, request, response, log), generation)))
      return false;
    transferSizes.forget(request.url);
    onCached?.();
    return true;
  };

  /** Installs the packs in order. Returns false when the offline copy was turned off or reset. */
  const installGroupPacks = async (install: GroupInstall): Promise<boolean> => {
    const { group } = install;
    const packs = [...group.packs].sort(
      (left, right) => Number(failedPackUrls.has(left.url)) - Number(failedPackUrls.has(right.url)),
    );
    // Group installs MUST stay sequential. That keeps a low-priority warmup from opening one connection per pack.
    for (const pack of packs) {
      if (!(await installGroupPack(install, pack))) return false;
      if (install.failedPacks >= MAX_GROUP_PACK_FAILURES) {
        log("identify group install stopped after repeated pack failures", {
          failedPacks: install.failedPacks,
          group: group.id,
        });
        break;
      }
    }
    return true;
  };

  const removeGroupFromQueue = (groupId: string) => {
    if (queue) queue = queue.filter((unit) => !(unit.kind === "identify-group" && unit.group.id === groupId));
  };

  const installGroupWith = async (
    fetcher: WarmupFetcher,
    groupId: string,
    onBytes?: (delta: number) => void,
    onCached?: () => void,
  ) => {
    if (policy && !(await policy.isEnabled())) return null;
    const generation = policy?.token();
    const group = identifyOptionalGroups.find((candidate) => candidate.id === groupId);
    if (!group) throw new Error(`Unknown ROM identify pack group: ${groupId}`);
    const cache = await caches.open(identifyOptionalCacheName);
    // One failed pack must not keep the rest of the group from downloading. The group still fails
    // after the loop, so it is not marked installed and retries only the packs it is missing. A
    // storage error is systemic (quota, cache failure), so it throws at once instead.
    const install: GroupInstall = { cache, failedPacks: 0, fetcher, generation, group, onBytes, onCached };
    if (!(await installGroupPacks(install))) return null;
    if (install.firstFailure) throw install.firstFailure.error;
    const marked = await writeForGeneration(
      () => cache.put(optionalGroupMarkerUrl(scope, group.id), new Response(optionalGroupRevision(group))),
      generation,
    );
    if (!marked) return null;
    removeGroupFromQueue(group.id);
    return { id: group.id, installed: true as const, label: group.label, packs: group.packs.length };
  };

  // A user-selected group downloads at normal priority and joins the offline set.
  const installIdentifyGroup = async (groupId: string) => {
    const result = await installGroupWith(fetchForInteractive, groupId);
    if (!result) throw new Error("Offline copy is disabled");
    const cache = await caches.open(identifyOptionalCacheName);
    const wanted = await readWantedGroupIds(cache);
    if (!wanted.has(groupId)) await writeWantedGroupIds(cache, new Set([...wanted, groupId]));
    return result;
  };

  /** Every optional group with whether it is kept offline and already stored. */
  const getIdentifyGroupState = async (): Promise<IdentifyGroupState[]> => {
    const cache = await caches.open(identifyOptionalCacheName);
    const installed = await Promise.all(identifyOptionalGroups.map((group) => isGroupInstalled(cache, group)));
    const wanted = await readWantedGroupIds(cache, installed);
    return identifyOptionalGroups.flatMap((group, index) =>
      group.required
        ? []
        : [
            {
              id: group.id,
              installed: installed[index] ?? false,
              label: group.label,
              packs: group.packs.length,
              sizeBytes: groupBytes(group),
              wanted: wanted.has(group.id),
            },
          ],
    );
  };

  /** Unticking a group deletes its cache to reclaim space. On-demand fetches remain available. */
  const setIdentifyGroupWanted = async (groupId: string, isWanted: boolean): Promise<IdentifyGroupState[]> => {
    const group = identifyOptionalGroups.find((candidate) => candidate.id === groupId);
    if (!group) throw new Error(`Unknown ROM identify pack group: ${groupId}`);
    if (group.required) throw new Error(`ROM identify pack group is always kept offline: ${groupId}`);
    const cache = await caches.open(identifyOptionalCacheName);
    const current = await readWantedGroupIds(cache);
    if (isWanted === current.has(groupId)) return getIdentifyGroupState();
    const wanted = new Set(current);
    if (isWanted) wanted.add(groupId);
    else wanted.delete(groupId);
    await writeWantedGroupIds(cache, wanted);
    if (!isWanted) {
      await removeGroupFromCache(cache, group);
      removeGroupFromQueue(groupId);
    } else if (queue && !queue.some((unit) => unit.kind === "identify-group" && unit.group.id === groupId)) {
      queue = [...queue, { group, kind: "identify-group" }];
    }
    log("identify group offline preference changed", { groupId, wanted: isWanted });
    return getIdentifyGroupState();
  };

  const downloadEmulatorJsFile = async (
    unit: Extract<WarmupUnit, { kind: "emulatorjs-file" }>,
    onBytes?: (delta: number) => void,
  ) => {
    if (policy && !(await policy.isEnabled())) return false;
    const generation = policy?.token();
    const cache = await caches.open(emulatorJsCacheName);
    const url = emulatorJsAssetUrl(unit.path);
    const expectedSha256 = expectedEmulatorJsSha256(unit.path, unit.sha256);
    const existing = await cache.match(url);
    if (existing && (!expectedSha256 || existing.headers.get(EMULATORJS_SHA256_HEADER) === expectedSha256)) {
      onBytes?.(installWeight(unit) ?? 0);
      return true;
    }
    if (!(await isCurrentGeneration(generation))) return false;
    const response = await fetchForWarmup(url);
    if (!response.ok) throw new Error(`EmulatorJS warm-up download failed with HTTP ${response.status}: ${unit.path}`);
    const buffer = await readWithByteProgress(response, weightedByteProgress(unit, onBytes));
    await assertLockedSha256(buffer, expectedSha256, unit.path);
    // Stamp the headers first, so the cache stores the buffer, not a stream.
    // Headless Chrome's Cache.put can fail on a large streamed body.
    const stamped = withEmulatorJsSha256(new Response(null, response), expectedSha256);
    const cachedResponse = bufferedResponse(stamped, buffer, encodedSizeOf(url));
    const stored = await writeForGeneration(() => cacheWithDownloadLog(cache, url, cachedResponse, log), generation);
    if (!stored) return false;
    transferSizes.forget(url);
    return true;
  };

  /** Write the completion marker once no emulatorjs file unit remains. */
  const finishEmulatorJsIfComplete = async () => {
    if (policy && !(await policy.isEnabled())) return;
    const generation = policy?.token();
    if (queue?.some((unit) => unit.kind === "emulatorjs-file")) return;
    const cache = await caches.open(emulatorJsCacheName);
    if (await isEmulatorJsComplete(cache)) return;
    const manifest = await loadEmulatorJsManifest();
    const cachedUrls = await cachedRequestUrls(cache);
    for (const file of manifest.files) {
      if (!cachedUrls.has(emulatorJsAssetUrl(file.path))) return;
    }
    const marker = new Response(emulatorJsRevision, { headers: { "content-type": "text/plain" } });
    if (policy) await policy.write(() => cache.put(emulatorJsMarkerUrl, marker), generation);
    else await cache.put(emulatorJsMarkerUrl, marker);
    log("emulatorjs warm-up complete", { version: emulatorJsVersion });
  };

  const cachedEmulatorJsUnitState = async (units: WarmupUnit[]): Promise<{ bytes: number; files: number }> => {
    let bytes = 0;
    let files = 0;
    if (!units.some((unit) => unit.kind === "emulatorjs-file")) return { bytes, files };
    const cachedUrls = await cachedRequestUrls(await caches.open(emulatorJsCacheName));
    for (const unit of units) {
      if (unit.kind === "emulatorjs-file" && cachedUrls.has(emulatorJsAssetUrl(unit.path))) {
        bytes += installWeight(unit) ?? 0;
        files += 1;
      }
    }
    return { bytes, files };
  };

  /** Download callbacks credit cached files through onBytes. Interim math MUST
   * subtract them from its baseline to prevent double counting and percentage overshoot. */
  /** Weight of the units' files already cached, and how many EmulatorJS files that is. */
  const cachedUnitState = async (units: WarmupUnit[]): Promise<{ bytes: number; files: number }> => {
    const { bytes: emulatorJsBytes, files } = await cachedEmulatorJsUnitState(units);
    let bytes = emulatorJsBytes;
    for (const unit of units) {
      if (unit.kind !== "identify-group") continue;
      const cachedUrls = await cachedRequestUrls(await caches.open(identifyOptionalCacheName));
      bytes += cachedGroupState(cachedUrls, unit.group).bytes;
    }
    return { bytes, files };
  };

  const unitLabel = (unit: WarmupUnit) =>
    unit.kind === "emulatorjs-file" ? `emulatorjs:${unit.path}` : `identify-group:${unit.group.id}`;

  const unitDetail = (unit: WarmupUnit, batchSize = 1): WarmupDetail =>
    unit.kind === "emulatorjs-file"
      ? { kind: "emulatorjs", name: batchSize > 1 ? `${unit.path} (+${batchSize - 1})` : unit.path }
      : { kind: "identify-group", name: unit.group.label };

  // Install weight, which also budgets a batch: a round's length is download time.
  const unitBytes = (unit: WarmupUnit) =>
    unit.kind === "emulatorjs-file" ? (installWeight(unit) ?? 0) : groupInstallBytes(unit.group);

  /** A pump downloads one identify group or a bounded EmulatorJS batch. The
   * detail line names the batch's largest file. */
  const nextBatch = (units: WarmupUnit[]): WarmupUnit[] => {
    if (units[0]?.kind !== "emulatorjs-file") return units.slice(0, 1);
    const batch = takeDownloadBatch(
      units.filter((unit) => unit.kind === "emulatorjs-file"),
      { byteBudget: roundSmallFileBytes, minFiles: emulatorJsBatchSize, sizeOf: unitBytes },
    );
    return batch.sort((left, right) => unitBytes(right) - unitBytes(left));
  };

  /** Move failed units behind the rest of the live queue so the next pump tries another unit.
   * Match by identity in the live queue: a priority bump or group toggle can replace or reorder it mid-pump. */
  const deferFailedUnits = (failed: WarmupUnit[]) => {
    if (!queue || failed.length === 0) return;
    const deferred = queue.filter((unit) => failed.includes(unit));
    if (deferred.length === 0) return;
    queue = [...queue.filter((unit) => !failed.includes(unit)), ...deferred];
    log("warm-up unit failed; deferred behind the rest of the queue", {
      units: deferred.map((unit) => unitLabel(unit)),
    });
  };

  // Pumps MUST run serially. Concurrent clients can take the same head unit and discard work when one removes it.
  let pumpChain: Promise<unknown> = Promise.resolve();

  const processNextUnit = async (
    onInterim?: (progress: WarmupProgress) => void,
    identifyGroupIds?: string[],
  ): Promise<WarmupUnit | undefined> => {
    if (policy && !(await policy.isEnabled())) return undefined;
    const queued = await getQueue();
    // A priority bump is not permission to download the next unrelated unit.
    // Keep the full queue intact so an explicit offline download can resume it.
    const units = identifyGroupIds
      ? queued.filter((unit) => unit.kind === "identify-group" && identifyGroupIds.includes(unit.group.id))
      : queued;
    const unit = units[0];
    if (!unit) {
      // Runtime requests can fill the queue's files before its completion marker exists.
      await finishEmulatorJsIfComplete();
      return unit;
    }
    const batch = nextBatch(units);
    const batchHead = batch[0] ?? unit;
    // Add in-flight bytes to one batch baseline so progress rises during the download.
    let onBytes: ((delta: number) => void) | undefined;
    let onCached: (() => void) | undefined;
    // Share of each EmulatorJS file in the batch downloaded so far, from 0 to 1.
    const fileShares = new Map<WarmupUnit, number>();
    let flushInterims = () => Promise.resolve();
    if (onInterim) {
      const [baseline, batchCached] = await Promise.all([getReadyState(), cachedUnitState(batch)]);
      // Like the bytes below, the batch's cached files are credited again by their shares.
      const baseCachedFiles = Math.max(0, baseline.cachedFiles - batchCached.files);
      const detail = unitDetail(batchHead, batch.length);
      const label = unitLabel(batchHead);
      const unitTotalBytes = batch.reduce((sum, batchUnit) => sum + unitBytes(batchUnit), 0);
      // onBytes credits the batch's cached share again. Remove it from the baseline so cachedBytes stays monotonic.
      const baseCachedBytes = Math.max(0, baseline.cachedBytes - batchCached.bytes);
      let loadedBytes = 0;
      const progress = createOfflineProgressReporter(
        async () => {
          const unitLoadedBytes = Math.min(loadedBytes, unitTotalBytes || loadedBytes);
          const batchFiles = [...fileShares.values()].reduce((sum, share) => sum + share, 0);
          return installProgress.record({
            ...baseline,
            cachedBytes: Math.min(baseCachedBytes + unitLoadedBytes, baseline.totalBytes || Number.MAX_SAFE_INTEGER),
            detail,
            partialFiles: Math.max(0, baseCachedFiles + batchFiles - baseline.cachedFiles),
            ready: false,
            unit: label,
            unitLoadedBytes,
            unitTotalBytes,
          });
        },
        onInterim,
        (error) => log("offline progress failed", { error: error instanceof Error ? error.message : String(error) }),
      );
      const cacheRefresh = createCoalescedRefresh(
        async () => {
          const state = await getReadyState();
          baseline.cachedFiles = state.cachedFiles;
          baseline.pendingUnits = state.pendingUnits;
          baseline.transferredBytes = state.transferredBytes;
          baseline.transferBytesIncomplete = state.transferBytesIncomplete;
          await progress.update(true);
        },
        (error) =>
          log("offline cache progress failed", { error: error instanceof Error ? error.message : String(error) }),
      );
      onCached = cacheRefresh.request;
      flushInterims = async () => {
        await cacheRefresh.settled();
        await progress.flush();
      };
      onBytes = (delta) => {
        loadedBytes += delta;
        void progress.update();
      };
      // The first update MUST name the unit even before its percentage changes.
      void progress.update();
    }
    const onFileBytes = (unit: WarmupUnit) =>
      onBytes &&
      ((delta: number) => {
        const weight = unitBytes(unit);
        fileShares.set(unit, weight > 0 ? Math.min(1, (fileShares.get(unit) ?? 0) + delta / weight) : 0);
        onBytes(delta);
      });
    // Remove completed files by identity because a priority bump can replace or reorder the live queue.
    const failedUnits: WarmupUnit[] = [];
    try {
      const results = await settleWithConcurrency(batch, emulatorJsBatchSize, async (batchUnit) => {
        try {
          if (batchUnit.kind === "emulatorjs-file") {
            const stored = await downloadEmulatorJsFile(batchUnit, onFileBytes(batchUnit));
            onCached?.();
            if (stored && queue) queue = queue.filter((candidate) => candidate !== batchUnit);
          } else {
            await installGroupWith(fetchForWarmup, batchUnit.group.id, onBytes, onCached);
          }
        } catch (error) {
          failedUnits.push(batchUnit);
          throw error;
        }
      });
      const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
      if (failure) throw failure.reason;
    } finally {
      deferFailedUnits(failedUnits);
      await flushInterims();
    }
    if (batch.some((batchUnit) => batchUnit.kind === "emulatorjs-file")) await finishEmulatorJsIfComplete();
    return batchHead;
  };

  const runNextUnit = (
    onInterim?: (progress: WarmupProgress) => void,
    identifyGroupIds?: string[],
  ): Promise<WarmupProgress> => {
    const generation = policy?.token();
    const process = () =>
      policy && generation !== policy.token()
        ? Promise.resolve(undefined)
        : processNextUnit(onInterim, identifyGroupIds);
    const run = pumpChain.then(process, process);
    pumpChain = run.catch(() => undefined);
    return run.then(async (unit) => {
      const state = await getReadyState();
      return installProgress.record({
        ...state,
        detail: unit ? unitDetail(unit) : null,
        unit: unit ? unitLabel(unit) : null,
        unitLoadedBytes: null,
        unitTotalBytes: null,
      });
    });
  };

  const bumpPriority = (target: WarmupBumpTarget) => {
    if (!queue) {
      // Build before reordering. The following pump awaits getQueue before it reads the queue.
      getQueue()
        .then(() => bumpPriority(target))
        .catch((error) => {
          log("warm-up bump dropped; queue build failed", {
            error: error instanceof Error ? error.message : String(error),
            target: target.kind,
          });
        });
      return;
    }
    const matches = (unit: WarmupUnit) =>
      target.kind === "emulatorjs"
        ? unit.kind === "emulatorjs-file"
        : unit.kind === "identify-group" && target.groupIds.includes(unit.group.id);
    const bumped = queue.filter(matches);
    if (!bumped.length) return;
    queue = [...bumped, ...queue.filter((unit) => !matches(unit))];
    log("warm-up priority bumped", { target: target.kind, units: bumped.length });
  };

  const serveOptionalIdentifyPack = async (request: Request): Promise<Response> => {
    const requestUrl = new URL(request.url);
    const enabled = !policy || (await policy.isEnabled());
    const generation = policy?.token();
    const cache = enabled ? await caches.open(identifyOptionalCacheName) : null;
    const cached = await cache?.match(request.url);
    if (cached) {
      log("identify pack served from cache", { url: requestUrl.pathname });
      return cached;
    }
    const pack = identifyOptionalGroups
      .flatMap((group) => group.packs)
      .find((candidate) => new URL(candidate.url, scope).pathname === requestUrl.pathname);
    if (!pack) {
      log("identify pack is not in this worker's pack table", { url: requestUrl.pathname });
      throw new Error(`ROM identify pack is not in this worker's pack table: ${requestUrl.pathname}`);
    }
    // The table matches by pathname, so log both digests to detect a page and worker revision mismatch.
    log("identify pack fetch", {
      requestedSha256: requestUrl.searchParams.get("sha256") || "none",
      tableSha256: pack.sha256,
      url: requestUrl.pathname,
    });
    // An identify run MAY fetch one pack before group installation. Keep the group marker absent and use interactive priority.
    const { request: packRequest, response } = await fetchVerifiedPack(
      pack,
      scope,
      fetchForInteractive,
      undefined,
      log,
    );
    if (cache) {
      const write = () => cacheWithDownloadLog(cache, packRequest, response.clone(), log);
      const stored = await writeIfRoom(async () => (policy ? policy.write(write, generation) : (await write(), true)));
      if (stored) transferSizes.forget(packRequest.url);
    }
    return response;
  };

  const reset = () => {
    queueGeneration += 1;
    queue = null;
    queuePromise = null;
    manifestPromise = null;
    transferSizes.clear();
    failedPackUrls.clear();
    installProgress.reset();
  };

  return {
    bumpPriority,
    getCachedFiles,
    getIdentifyGroupState,
    getReadyState,
    installIdentifyGroup,
    removeOutdatedIdentifyPacks,
    runNextUnit,
    reset,
    serveOptionalIdentifyPack,
    setIdentifyGroupWanted,
    installProgress,
  };
};

export {
  createOfflineWarmup,
  EMULATORJS_COMPLETE_MARKER_PATH,
  EMULATORJS_SHA256_HEADER,
  matchesSha256,
  emulatorJsRevisionOf,
  withEmulatorJsSha256,
};
export type { OfflineCachedFile, OfflineReadyState, WarmupBumpTarget, WarmupProgress };
