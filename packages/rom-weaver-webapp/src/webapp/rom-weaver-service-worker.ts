/// <reference lib="webworker" />

const MANIFEST_PATH_REGEX = /\/manifest\.json$/i;
const INDEX_HTML_PATH_REGEX = /\/index\.html$/i;
const VITE_INTERNAL_PATH_REGEX = /\/(@fs|@id|@vite)\//;
const SOURCE_OR_NODE_MODULES_PATH_REGEX = /\/(src|node_modules)\//;
const SOURCE_MODULE_EXTENSION_REGEX = /\.(?:[cm]?js|jsx|ts|tsx|css)$/i;

import { cacheNames, setCacheNameDetails } from "workbox-core";
import type { WorkboxPlugin } from "workbox-core/types.js";
import {
  addPlugins,
  cleanupOutdatedCaches,
  getCacheKeyForURL,
  matchPrecache,
  precacheAndRoute,
} from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { bytesEqual } from "../lib/bytes-equal.ts";
import { APP_BUILD_VERSION } from "./build-version.ts";
import {
  createOfflineWarmup,
  EMULATORJS_COMPLETE_MARKER_PATH,
  EMULATORJS_SHA256_HEADER,
  matchesSha256,
  emulatorJsRevisionOf,
  withEmulatorJsSha256,
} from "./offline-warmup.ts";
import { createCoalescedRefresh, createOfflineProgressReporter } from "./pwa/offline-progress-reporter.ts";
import { prioritizePrecacheInstallRequest } from "./pwa/fetch-priority.ts";
import { createDeferredPrecache } from "./pwa/deferred-precache.ts";
import { type InstallWeighted, installCredit, installWeight } from "./pwa/install-weight.ts";
import { createOfflineCompletenessMarker } from "./pwa/offline-completeness-marker.ts";
import { createOfflineCopyPolicy, writeIfRoom } from "./pwa/offline-copy-policy.ts";
import { createDocsImagePolicy } from "./pwa/docs-image-format.ts";
import { cacheWithDownloadLog, fetchWithDownloadLog, observeDownloadTimings } from "./pwa/offline-download-log.ts";
import {
  createCachedTransferSizeReader,
  keepResourceTimingsRecording,
  withMeasuredEncodedSize,
} from "./pwa/response-encoded-size.ts";
import { ROOT_BASE_TAG } from "./pwa/document-base.mjs";
import { routeDocumentCandidates } from "./pwa/route-documents.ts";
import { createServiceWorkerCachePolicy, findStaleServiceWorkerCaches } from "./pwa/service-worker-cache-policy.ts";

declare const __EMULATORJS_FILES__: Readonly<Record<string, string>> | undefined;
declare const __EMULATORJS_VERSION__: string;
// Paths the host redirects (from `_redirects`); the build injects them.
declare const __REDIRECT_SOURCE_PATHS__: string[];
declare const __IDENTIFY_OPTIONAL_PACK_GROUPS__: Array<{
  id: string;
  label: string;
  packs: Array<{ sha256: string; sizeBytes?: number; transferSizeBytes?: number; url: string }>;
  required?: boolean;
}>;

type OfflinePrecacheEntry = {
  revision?: string | null;
  url: string;
  install?: boolean;
  sizeBytes?: number;
  transferSizeBytes?: number;
  pack?: string;
};
declare let self: ServiceWorkerGlobalScope;

const PRECACHE_ID = "rom-weaver";
const COI_COEP_CREDENTIALLESS_ACTION = "set-coep-credentialless";
const COI_HEADER_COEP = "Cross-Origin-Embedder-Policy";
const COI_HEADER_COOP = "Cross-Origin-Opener-Policy";
const COI_HEADER_CORP = "Cross-Origin-Resource-Policy";
const getDevBuildToken = () => {
  if (!import.meta.env.DEV) return "";
  try {
    const query = new URL(self.location.href).searchParams;
    return query.get("build") || "";
  } catch {
    return "";
  }
};
const DEV_BUILD_TOKEN = getDevBuildToken();
const PRECACHE_VERSION = import.meta.env.DEV
  ? DEV_BUILD_TOKEN || APP_BUILD_VERSION || "dev"
  : APP_BUILD_VERSION || "unknown";

setCacheNameDetails({
  precache: PRECACHE_ID,
  prefix: "precache",
  runtime: `${PRECACHE_ID}-runtime-${PRECACHE_VERSION}`,
});

const PRECACHE_NAME = cacheNames.precache;
const RUNTIME_CACHE_NAME = cacheNames.runtime;
const MANAGED_CACHE_PREFIX = `${cacheNames.prefix}-${PRECACHE_ID}-`;
const EMULATORJS_FILES: Readonly<Record<string, string>> =
  typeof __EMULATORJS_FILES__ === "undefined" ? {} : __EMULATORJS_FILES__;
const EMULATORJS_CACHE_PREFIX = `${MANAGED_CACHE_PREFIX}emulatorjs-`;
const EMULATORJS_CACHE_NAME = `${MANAGED_CACHE_PREFIX}emulatorjs`;
const EMULATORJS_REVISION = emulatorJsRevisionOf(__EMULATORJS_VERSION__, EMULATORJS_FILES);
const IDENTIFY_OPTIONAL_CACHE_NAME = `${MANAGED_CACHE_PREFIX}identify-optional`;
const DEFERRED_CACHE_NAME = `${MANAGED_CACHE_PREFIX}app-deferred`;
const OUTGOING_BUILD_CACHE_NAME = `${MANAGED_CACHE_PREFIX}outgoing-build`;
const OFFLINE_POLICY_CACHE_NAME = `${MANAGED_CACHE_PREFIX}offline-policy`;
const offlineCopyPolicy = createOfflineCopyPolicy(OFFLINE_POLICY_CACHE_NAME, self.registration.scope);
const docsImagePolicy = createDocsImagePolicy(OFFLINE_POLICY_CACHE_NAME, self.registration.scope);
const CACHE_POLICY = createServiceWorkerCachePolicy({
  additionalCacheNames: [DEFERRED_CACHE_NAME, OUTGOING_BUILD_CACHE_NAME, OFFLINE_POLICY_CACHE_NAME],
  emulatorJsCacheName: EMULATORJS_CACHE_NAME,
  emulatorJsCachePrefix: EMULATORJS_CACHE_PREFIX,
  identifyOptionalCacheName: IDENTIFY_OPTIONAL_CACHE_NAME,
  managedCachePrefix: MANAGED_CACHE_PREFIX,
  precacheName: PRECACHE_NAME,
  runtimeCacheName: RUNTIME_CACHE_NAME,
});
const SW_LOG_PREFIX = "[rom-weaver-sw]";
// In-memory COEP mode. Volatile: resets to the credentialless default whenever the worker thread is
// terminated and respawned (notably on mobile Safari). The durable copy below survives that so a page
// that already degraded to require-corp keeps isolating after a respawn instead of silently falling back.
let coepCredentialless = true;
// Synthetic cache entry that persists the discovered COEP mode across worker restarts.
const COEP_MODE_URL = new URL("/__rom-weaver-coep-mode__", self.location.origin).href;
const COEP_MODE_REQUIRE_CORP = "require-corp";
const COEP_MODE_CREDENTIALLESS = "credentialless";
let coepModeHydrated = false;
let coepModeHydration: Promise<boolean> | null = null;

// A worker logs to its own console, which a bug report from a user never
// contains: the page's exported log is the artifact that reaches us. Every
// line goes to both, and a line written while no window client exists (an
// install, a warm-up or a fetch with every tab closed) is held until one
// connects. Failures are swallowed: a log line MUST NOT be able to break the
// operation it describes.
type ServiceWorkerLogEntry = {
  details?: Record<string, unknown>;
  /** Set for a line the page shows at its default log level. */
  level?: "info";
  message: string;
  timestamp: string;
};

// The backlog covers a page that is starting up, not a whole offline session,
// so it drops its oldest entries rather than growing without bound.
const LOG_BACKLOG_LIMIT = 200;
const logBacklog: ServiceWorkerLogEntry[] = [];

const writeServiceWorkerConsole = ({ details, message }: ServiceWorkerLogEntry) => {
  if (details) console.info(SW_LOG_PREFIX, message, details);
  else console.info(SW_LOG_PREFIX, message);
};

const postServiceWorkerLog = (client: Client, entry: ServiceWorkerLogEntry, queued: boolean) => {
  try {
    client.postMessage({
      action: "service-worker-log",
      details: entry.details,
      ...(entry.level ? { level: entry.level } : {}),
      message: entry.message,
      queued,
      timestamp: entry.timestamp,
    });
    return true;
  } catch {
    // A detail value that cannot be cloned costs this one delivery.
    return false;
  }
};

/**
 * Send the backlog, plus `entry` when one is being logged now, to every window
 * client. With no client to take them the entries go back on the backlog, in
 * order, for the next page that connects.
 */
const flushServiceWorkerLogs = async (entry?: ServiceWorkerLogEntry) => {
  const pending = [...logBacklog.splice(0), ...(entry ? [entry] : [])];
  if (!pending.length) return;
  let clients: readonly Client[] = [];
  try {
    clients = await (self.clients?.matchAll({ includeUncontrolled: true, type: "window" }) ?? []);
  } catch {
    // No client access at all (a test double, a context still starting up).
  }
  if (!clients.length) {
    logBacklog.push(...pending);
    if (logBacklog.length > LOG_BACKLOG_LIMIT) logBacklog.splice(0, logBacklog.length - LOG_BACKLOG_LIMIT);
    return;
  }
  for (const client of clients) {
    for (const queuedEntry of pending) postServiceWorkerLog(client, queuedEntry, queuedEntry !== entry);
  }
};

const createServiceWorkerLogEntry = (message: string, details?: Record<string, unknown>, level?: "info") => {
  const entry: ServiceWorkerLogEntry = { details, level, message, timestamp: new Date().toISOString() };
  writeServiceWorkerConsole(entry);
  return entry;
};

const logServiceWorker = (message: string, details?: Record<string, unknown>, level?: "info") => {
  const entry = createServiceWorkerLogEntry(message, details, level);
  void flushServiceWorkerLogs(entry).catch(() => undefined);
};

const formatError = (error: unknown) => {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
};

const runServiceWorkerPhase = async (phase: string, run: () => Promise<unknown>) => {
  const startedAt = performance.now();
  logServiceWorker("service worker phase started", { phase });
  try {
    await run();
    logServiceWorker("service worker phase complete", { phase, elapsedMs: Math.round(performance.now() - startedAt) });
  } catch (error) {
    logServiceWorker("service worker phase failed", {
      phase,
      elapsedMs: Math.round(performance.now() - startedAt),
      error: formatError(error),
    });
    throw error;
  }
};

/** Copies the COEP mode an older runtime cache stored into `cache`, and returns it. */
const adoptOlderCoepMode = async (cache: Cache): Promise<Response | undefined> => {
  const olderRuntimeCaches = (await caches.keys())
    .filter((name) => name.startsWith(`${MANAGED_CACHE_PREFIX}runtime-`) && name !== RUNTIME_CACHE_NAME)
    .reverse();
  for (const name of olderRuntimeCaches) {
    const stored = await (await caches.open(name)).match(COEP_MODE_URL);
    if (stored) {
      await cache.put(COEP_MODE_URL, stored.clone());
      return stored;
    }
  }
  return undefined;
};

const hydrateCoepMode = async (): Promise<boolean> => {
  try {
    const cache = await caches.open(RUNTIME_CACHE_NAME);
    const stored = (await cache.match(COEP_MODE_URL)) ?? (await adoptOlderCoepMode(cache));
    if (stored) {
      coepCredentialless = (await stored.text()) !== COEP_MODE_REQUIRE_CORP;
      logServiceWorker("hydrated persisted COEP mode", { coepCredentialless });
    }
  } catch (err) {
    logServiceWorker("COEP mode hydration failed", { error: formatError(err) });
  } finally {
    coepModeHydrated = true;
  }
  return coepCredentialless;
};

// Lazily load the persisted COEP mode into the in-memory flag. Only the first call after a (re)spawn
// touches CacheStorage; later calls return the cached flag, so this is cheap to call per request.
const ensureCoepModeHydrated = async (): Promise<boolean> => {
  if (coepModeHydrated) return coepCredentialless;
  if (!coepModeHydration) coepModeHydration = hydrateCoepMode();
  return coepModeHydration;
};

// Update both the in-memory flag and the durable copy so the choice survives a worker restart.
const persistCoepMode = async (credentialless: boolean): Promise<void> => {
  await ensureCoepModeHydrated();
  coepCredentialless = credentialless;
  try {
    const cache = await caches.open(RUNTIME_CACHE_NAME);
    await cache.put(
      COEP_MODE_URL,
      new Response(credentialless ? COEP_MODE_CREDENTIALLESS : COEP_MODE_REQUIRE_CORP, {
        headers: { "content-type": "text/plain" },
      }),
    );
    logServiceWorker("persisted COEP mode", { coepCredentialless: credentialless });
  } catch (err) {
    logServiceWorker("COEP mode persist failed", { credentialless, error: formatError(err) });
  }
};

const isSameOriginRequest = (url: URL) => url.origin === self.location.origin;

const getAppBasePath = () => {
  try {
    return new URL("./", self.registration.scope).pathname;
  } catch {
    return "/";
  }
};

const APP_BASE_PATH = getAppBasePath().replace(/\/?$/, "/");
const EMULATORJS_MANIFEST_PATH = `${APP_BASE_PATH}emulatorjs/manifest.json`;
const EMULATORJS_DATA_PATH_PREFIX = `${APP_BASE_PATH}emulatorjs/data/`;

const isEmulatorJsAssetRequest = (request: Request, url: URL) =>
  request.method === "GET" &&
  isSameOriginRequest(url) &&
  (url.pathname === EMULATORJS_MANIFEST_PATH || url.pathname.startsWith(EMULATORJS_DATA_PATH_PREFIX));

const isManifestRequest = (request: Request, url: URL) =>
  request.destination === "manifest" || MANIFEST_PATH_REGEX.test(url.pathname);

const isHtmlRequest = (request: Request, url: URL) =>
  request.destination === "document" ||
  request.mode === "navigate" ||
  (request.headers.get("accept") || "").indexOf("text/html") !== -1 ||
  url.pathname === "/" ||
  INDEX_HTML_PATH_REGEX.test(url.pathname);

const isDevSourceRequest = (request: Request, url: URL) => {
  if (!import.meta.env.DEV) return false;
  if (request.destination === "script" || request.destination === "style") return true;
  return (
    VITE_INTERNAL_PATH_REGEX.test(url.pathname) ||
    SOURCE_OR_NODE_MODULES_PATH_REGEX.test(url.pathname) ||
    SOURCE_MODULE_EXTENSION_REGEX.test(url.pathname)
  );
};

const shouldUseNetworkFirst = (request: Request, url: URL) => {
  if (request.method !== "GET" || !isSameOriginRequest(url)) return false;
  if (isEmulatorJsAssetRequest(request, url)) return false;
  return isHtmlRequest(request, url) || isManifestRequest(request, url) || isDevSourceRequest(request, url);
};

const getCrossOriginIsolationHeaders = (sourceHeaders: HeadersInit = {}, credentialless = coepCredentialless) => {
  const headers = new Headers(sourceHeaders);
  // Preserve an explicit server COEP policy, including require-corp on hosts that do not use credentialless.
  // Replacing that policy can change whether the page becomes isolated.
  if (headers.has(COI_HEADER_COEP)) return headers;
  headers.set(COI_HEADER_COOP, "same-origin");
  headers.set(COI_HEADER_COEP, credentialless ? "credentialless" : "require-corp");
  if (credentialless) headers.delete(COI_HEADER_CORP);
  else headers.set(COI_HEADER_CORP, "cross-origin");
  return headers;
};

const withCrossOriginIsolationHeaders = (
  response: Response | undefined | null,
  credentialless = coepCredentialless,
) => {
  if (!response || response.status === 0) return response ?? undefined;
  return new Response(response.body, {
    headers: getCrossOriginIsolationHeaders(response.headers, credentialless),
    status: response.status,
    statusText: response.statusText,
  });
};

// Broadcast combined precache and warm-up progress on first install; update installs stay silent.
// Vite injects the manifest once, so other consumers MUST use this binding.
const PRECACHE_MANIFEST = self.__WB_MANIFEST as Array<string | OfflinePrecacheEntry>;
const INITIAL_MANIFEST = PRECACHE_MANIFEST.filter((entry) => typeof entry === "string" || entry.install !== false);
const DEFERRED_MANIFEST = PRECACHE_MANIFEST.filter(
  (entry): entry is OfflinePrecacheEntry => typeof entry !== "string" && entry.install === false,
);

// Written beside the bundle by the build's manifestTransform, since workbox strips per-entry sizes.
// Absent in dev and on hosts serving an older bundle.
// The warm-up then falls back to entry counts.
// Each value is {sizeBytes, transferSizeBytes}; a bare number is a stored size.
const PRECACHE_SIZES_URL = new URL("precache-sizes.json", self.registration.scope).href;

const precacheEntryPath = (url: string) => new URL(url, self.registration.scope).pathname;

let precacheSizesPromise: Promise<Map<string, InstallWeighted>> | null = null;
const precacheTransferSizes = createCachedTransferSizeReader();

const isValidSize = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

/** Adds the usable entries of the parsed size file to `sizes`. */
const collectPrecacheSizes = (sizes: Map<string, InstallWeighted>, parsed: unknown) => {
  if (!(parsed && typeof parsed === "object")) return;
  for (const [url, value] of Object.entries(parsed as Record<string, unknown>)) {
    const { sizeBytes, transferSizeBytes } = (typeof value === "number" ? { sizeBytes: value } : (value ?? {})) as {
      sizeBytes?: unknown;
      transferSizeBytes?: unknown;
    };
    if (!isValidSize(sizeBytes)) continue;
    sizes.set(precacheEntryPath(url), {
      sizeBytes,
      ...(isValidSize(transferSizeBytes) ? { transferSizeBytes } : {}),
    });
  }
};

const readPrecacheSizes = async (): Promise<Map<string, InstallWeighted>> => {
  const sizes = new Map<string, InstallWeighted>();
  try {
    const response = await fetchForWarmup(PRECACHE_SIZES_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    collectPrecacheSizes(sizes, await response.json());
  } catch (err) {
    logServiceWorker("precache sizes unavailable; install progress falls back to entry counts", {
      error: formatError(err),
    });
  }
  return sizes;
};

/** Entry path to stored and download sizes, for the entries the build could measure. */
const loadPrecacheSizes = (): Promise<Map<string, InstallWeighted>> => {
  if (!precacheSizesPromise) precacheSizesPromise = readPrecacheSizes();
  return precacheSizesPromise;
};

/** Stored and download sizes of a manifest entry. The build's size file fills what the entry lacks. */
const precacheEntryWeights = (entry: string | OfflinePrecacheEntry | undefined, fallback?: InstallWeighted) => {
  const own = typeof entry === "object" ? entry : undefined;
  return {
    sizeBytes: own?.sizeBytes ?? fallback?.sizeBytes,
    transferSizeBytes: own?.transferSizeBytes ?? fallback?.transferSizeBytes,
  };
};

/**
 * Bytes and entries of the precache, and how much of it is stored right now.
 * Measured from cache contents, so it is correct while the install is still
 * filling the cache and again once it is complete.
 */
const precacheState = async () => {
  const [sizes, cache, deferred] = await Promise.all([
    loadPrecacheSizes(),
    caches.open(PRECACHE_NAME),
    deferredPrecache.state(),
  ]);
  const cachedKeys = new Set((await cache.keys()).map((request) => request.url));
  let cachedBytes = 0;
  let cachedFiles = 0;
  let totalBytes = 0;
  let transferredBytes = deferred.transferredBytes;
  let transferBytesIncomplete = deferred.transferBytesIncomplete;
  const transferMeasurements: Array<Promise<void>> = [];
  for (const entry of INITIAL_MANIFEST) {
    const path = precacheEntryPath(typeof entry === "string" ? entry : entry.url);
    const weights = precacheEntryWeights(entry, sizes.get(path));
    const decodedSize = weights.sizeBytes;
    const weight = installWeight(weights) ?? 0;
    totalBytes += weight;
    const key = new URL(typeof entry === "string" ? entry : entry.url, self.registration.scope);
    if (typeof entry !== "string" && entry.revision) key.searchParams.set("__WB_REVISION__", entry.revision);
    if (cachedKeys.has(key.href)) {
      cachedBytes += weight;
      cachedFiles += 1;
      transferMeasurements.push(
        precacheTransferSizes.read(cache, key.href, decodedSize).then((encodedSize) => {
          if (encodedSize === null) transferBytesIncomplete = true;
          else transferredBytes += encodedSize;
        }),
      );
    }
  }
  await Promise.all(transferMeasurements);
  return {
    cachedBytes: cachedBytes + deferred.cachedBytes,
    deferredCachedBytes: deferred.cachedBytes,
    cachedFiles: cachedFiles + deferred.cachedFiles,
    totalBytes: totalBytes + deferred.totalBytes,
    totalFiles: INITIAL_MANIFEST.length + deferred.totalFiles,
    transferredBytes,
    transferBytesIncomplete,
  };
};

let firstInstallInProgress = false;
let precacheInstalledCount = 0;
let installStartedAt = 0;
let precacheInstallFailed = false;
/** Install weight already credited to each initial entry still downloading, by request URL. */
const precacheIncomingBytes = new Map<string, number>();

const postToWindowClients = async (message: Record<string, unknown>) => {
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
  for (const client of clients) client.postMessage(message);
};

// The install-time readout runs the same combined totals the warm-up reports
// later, so one percentage covers both stages instead of each filling its own.
const precacheProgress = createOfflineProgressReporter(
  async () => {
    const state = await offlineWarmup.getReadyState();
    state.cachedBytes = Math.min(
      state.totalBytes,
      state.cachedBytes + [...precacheIncomingBytes.values()].reduce((sum, value) => sum + value, 0),
    );
    return offlineWarmup.installProgress.record(state);
  },
  (state) => postToWindowClients({ action: "offline-precache-progress", ...state, phase: "precache", ready: false }),
  (error) => logServiceWorker("precache progress failed", { error: formatError(error) }),
);

const precachePlugin: WorkboxPlugin = {
  async requestWillFetch({ event, request }) {
    if (event.type === "install") logServiceWorker("precache download started", { url: new URL(request.url).pathname });
    return prioritizePrecacheInstallRequest(request, event);
  },
  async handlerDidComplete({ event, error, response, request }) {
    if (event.type !== "install") return;
    precacheInstalledCount += 1;
    if (error || !response) {
      precacheInstallFailed = true;
      logServiceWorker("precache install failed", {
        url: new URL(request.url).pathname,
        files: precacheInstalledCount,
        elapsedMs: Math.round(performance.now() - installStartedAt),
        error: error ? formatError(error) : "No precache response",
      });
    }
    const done = precacheInstalledCount >= INITIAL_MANIFEST.length;
    if (done && !precacheInstallFailed) {
      logServiceWorker("precache install complete", {
        files: precacheInstalledCount,
        elapsedMs: Math.round(performance.now() - installStartedAt),
      });
    }
    if (!firstInstallInProgress) return;
    await precacheProgress.update(done);
  },
  async fetchDidSucceed({ event, request, response }) {
    if (event.type !== "install" || !firstInstallInProgress || !response.body || !response.ok) return response;
    precacheIncomingBytes.set(request.url, 0);
    const sizes = await loadPrecacheSizes();
    const requested = new URL(request.url);
    requested.searchParams.delete("__WB_REVISION__");
    const entry = INITIAL_MANIFEST.find(
      (candidate) =>
        precacheEntryPath(typeof candidate === "string" ? candidate : candidate.url) === requested.pathname,
    );
    const weighted = precacheEntryWeights(entry, sizes.get(requested.pathname));
    let loadedBytes = 0;
    const body = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          loadedBytes += chunk.byteLength;
          precacheIncomingBytes.set(request.url, installCredit(weighted, loadedBytes));
          controller.enqueue(chunk);
          void precacheProgress.update();
        },
      }),
    );
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  },
  async cacheDidUpdate({ request }) {
    precacheTransferSizes.forget(request.url);
    if (!(await offlineCopyPolicy.isEnabled())) {
      await (await caches.open(PRECACHE_NAME)).delete(request);
      return;
    }
    const url = new URL(request.url);
    url.searchParams.delete("__WB_REVISION__");
    precacheIncomingBytes.delete(url.href);
    logServiceWorker("precache entry stored", { url: url.pathname });
  },
  async cacheWillUpdate({ event, request, response }) {
    // Workbox MUST cache successful install responses or it rejects the new worker. A runtime cache repair is optional.
    if (event?.type !== "install" && !(await offlineCopyPolicy.isEnabled())) return null;
    // Workbox drops its own defaultPrecacheCacheabilityPlugin as soon as any
    // other plugin defines cacheWillUpdate, so this handler MUST repeat that
    // plugin's guard: without it an error page answered during install is
    // precached under the asset's URL and served offline until the next build.
    if (!response || response.status >= 400) return null;
    // Stamp the download size onto entries the host sent without a
    // Content-Length - the prerendered documents, which are compressed on the
    // fly. Without it the cache inventory can only report what they occupy,
    // never what they cost to fetch.
    return withMeasuredEncodedSize(request.url, response);
  },
  async handlerWillRespond({ response }) {
    const credentialless = await ensureCoepModeHydrated();
    return withCrossOriginIsolationHeaders(response, credentialless) || response;
  },
};

const toCredentiallessNoCorsRequest = (request: Request, credentialless = coepCredentialless) => {
  // COEP `credentialless` affects cross-origin requests only. Same-origin ones keep a sign-in.
  if (!credentialless || request.mode !== "no-cors" || isSameOriginRequest(new URL(request.url))) return request;
  return new Request(request, { credentials: "omit" });
};

// `onHeaders` fires once the response headers arrive, before the body is buffered for the cache.
// A navigation's `preload` is the browser's own request for it; fetch only when it produced no response.
const fetchAndUpdateCache = async (
  request: Request,
  { onHeaders, preload }: { onHeaders?: (response: Response) => void; preload?: Promise<Response | undefined> } = {},
): Promise<Response> => {
  const credentialless = await ensureCoepModeHydrated();
  const generation = offlineCopyPolicy.token();
  const preloaded = await preload;
  if (preloaded) logServiceWorker("navigation preload answered", { status: preloaded.status, url: request.url });
  const fetchedResponse =
    preloaded ??
    (await fetchWithDownloadLog(toCredentiallessNoCorsRequest(request, credentialless), undefined, logServiceWorker));
  onHeaders?.(fetchedResponse);
  // Cache the network response without its isolation headers: the stored entry then carries the
  // server's true headers, so a later COEP-mode flip re-stamps it correctly at serve time instead
  // of replaying a stale injected mode. The download size is the one header added, and it says
  // nothing about isolation.
  if (fetchedResponse.ok && offlineCopyRequestedEnabled && (await offlineCopyPolicy.isEnabled())) {
    const cache = await caches.open(RUNTIME_CACHE_NAME);
    await writeIfRoom(() =>
      offlineCopyPolicy.write(
        async () =>
          cacheWithDownloadLog(
            cache,
            request,
            await withMeasuredEncodedSize(request.url, fetchedResponse.clone()),
            logServiceWorker,
          ),
        generation,
      ),
    );
  }
  return withCrossOriginIsolationHeaders(fetchedResponse, credentialless) || fetchedResponse;
};

// Precache keys and redirect sources are relative to the scope root, so lookups MUST drop the scope prefix
// (/rom-weaver/apply-rom-patches -> apply-rom-patches/index.html).
const scopePath = (pathname: string) => {
  if (pathname === APP_BASE_PATH.slice(0, -1)) return "/";
  return pathname.startsWith(APP_BASE_PATH) ? `/${pathname.slice(APP_BASE_PATH.length)}` : pathname;
};

// Built documents point at the origin root: 404.html has `<base href="/">`, and a route's index copy has
// `<base href="../">`, which only reaches the root from a trailing-slash URL. Under a sub-path scope, re-root
// either on the scope. A document that already carries another base is left alone, so it is never prefixed twice.
const ROUTE_BASE_PATTERN = /<base href="(?:\.\.\/)+" \/>/;
const rerootHtml = (html: string) => {
  if (APP_BASE_PATH === "/" || !(html.includes(ROOT_BASE_TAG) || ROUTE_BASE_PATTERN.test(html))) return html;
  // A replacer function keeps `$` in the scope literal.
  return html.replace(ROUTE_BASE_PATTERN, ROOT_BASE_TAG).replace(/href="\/(?!\/)/g, () => `href="${APP_BASE_PATH}`);
};

const rerootDocument = async (response: Response | undefined, status = response?.status) => {
  if (!response || response.status === 0) return response;
  if (APP_BASE_PATH === "/" && status === response.status) return response;
  const html = await response.clone().text();
  const rerooted = rerootHtml(html);
  if (rerooted === html && status === response.status) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  const statusText = status === response.status ? response.statusText : "Not Found";
  return new Response(rerooted, { headers, status, statusText });
};

// A route's page as the build wrote it, which is also what the host sends for the path.
const matchBuiltRouteDocument = async (url: URL) => {
  for (const candidate of routeDocumentCandidates(scopePath(url.pathname))) {
    const response = (await matchPrecache(candidate)) ?? (await deferredPrecache.match(candidate));
    if (response) return response;
  }
  return undefined;
};

const matchRouteDocument = async (url: URL) => await rerootDocument(await matchBuiltRouteDocument(url));

// The offline answer for a path this build lacks: the 404 page at the same URL. It is precached from a 200.
const notFoundDocument = async () => await rerootDocument(await matchPrecache("404.html"), 404);

const matchCachedResponse = async (request: Request, url: URL) => {
  const credentialless = await ensureCoepModeHydrated();
  const isPageNavigation = isTopLevelNavigation(request, url) && !requestPrefersMarkdown(request);
  const cachedResponse = isPageNavigation ? await matchCachedDocument(request, url) : await caches.match(request);
  if (cachedResponse) return withCrossOriginIsolationHeaders(cachedResponse, credentialless) || cachedResponse;
  if (isManifestRequest(request, url)) {
    const manifest = await matchPrecache("manifest.json");
    return withCrossOriginIsolationHeaders(manifest, credentialless) || manifest;
  }
  if (isHtmlRequest(request, url)) {
    const routeDocument = await matchRouteDocument(url);
    const fallbackDocument =
      scopePath(url.pathname) === "/" ? await matchPrecache("index.html") : await notFoundDocument();
    const html = routeDocument || fallbackDocument || (await matchPrecache("index.html")) || (await matchPrecache("/"));
    return withCrossOriginIsolationHeaders(html, credentialless) || html;
  }
  return undefined;
};

// A network-first navigation that has an exact cached copy gives up on a stalled fetch after this.
const NAVIGATION_NETWORK_TIMEOUT_MS = 3500;

const requestPrefersMarkdown = (request: Request) => (request.headers.get("accept") || "").includes("text/markdown");

const isTopLevelNavigation = (request: Request, url: URL) =>
  request.mode === "navigate" && request.method === "GET" && isSameOriginRequest(url);

// Only this worker's own precache: the runtime cache can hold a newer deploy's HTML, which references
// assets this worker has not precached. Paths with no precached document (404s, newer pages, redirect
// aliases such as /apply/) stay on the network so the server's answer wins.
// Fails closed: without the injected list no path is known to be safe, so none is served from cache.
const redirectSourcePaths = new Set(typeof __REDIRECT_SOURCE_PATHS__ === "undefined" ? [] : __REDIRECT_SOURCE_PATHS__);
const isRedirectSourcePath = (pathname: string) =>
  typeof __REDIRECT_SOURCE_PATHS__ === "undefined" || redirectSourcePaths.has(pathname);

const matchBuiltNavigation = async (url: URL) => {
  const pathname = scopePath(url.pathname);
  if (!offlineCopyRequestedEnabled || isRedirectSourcePath(pathname)) return undefined;
  if (pathname === "/") return await matchPrecache("index.html");
  return await matchBuiltRouteDocument(url);
};

// The scope root's page is served as built; a route's page is re-rooted under a sub-path scope.
const rerootNavigation = async (url: URL, built: Response | undefined) =>
  scopePath(url.pathname) === "/" ? built : await rerootDocument(built);

const matchPrecachedNavigation = async (url: URL) => await rerootNavigation(url, await matchBuiltNavigation(url));

const waitUntilEvent = (event: unknown, promise: Promise<unknown>) => {
  const waitUntil = (event as { waitUntil?: (promise: Promise<unknown>) => void } | undefined)?.waitUntil;
  if (typeof waitUntil === "function") waitUntil.call(event, promise);
};

// This worker's precached document first: a runtime-cached one can come from a newer deploy, whose
// build-info.js and chunks this worker does not hold.
const matchCachedDocument = async (request: Request, url: URL) =>
  (await matchPrecachedNavigation(url)) ?? (await caches.match(request));

const matchExactCachedNavigation = async (request: Request, url: URL) => {
  const cached = await matchCachedDocument(request, url);
  if (!cached) return undefined;
  const credentialless = await ensureCoepModeHydrated();
  return withCrossOriginIsolationHeaders(cached, credentialless) || cached;
};

// A page fetched from the network needs that deploy's build-info.js, not the precached copy. Every
// redirect hop shares one client, so each served document records its source again.
const networkDocumentClients = new Set<string>();

const getResultingClientId = (event: unknown) =>
  (event as { resultingClientId?: string } | undefined)?.resultingClientId;

const recordDocumentSource = (event: unknown, { network }: { network: boolean }) => {
  const clientId = getResultingClientId(event);
  if (!clientId) return;
  if (network) networkDocumentClients.add(clientId);
  else networkDocumentClients.delete(clientId);
};

const awaitNetworkDocument = async (fetching: Promise<Response>, event: unknown) => {
  const response = await fetching;
  recordDocumentSource(event, { network: true });
  return response;
};

// The launched page cannot hear the worker yet. Hold its timing until the page asks for the log.
const launchTimings = new Map<string, ServiceWorkerLogEntry>();
const LAUNCH_TIMING_LIMIT = 8;
const recordLaunchTiming = (event: unknown, details: Record<string, unknown>) => {
  const clientId = getResultingClientId(event);
  if (!clientId) return;
  launchTimings.set(clientId, createServiceWorkerLogEntry("launch page served from the offline copy", details, "info"));
  const [oldest] = launchTimings.keys();
  if (oldest !== undefined && launchTimings.size > LAUNCH_TIMING_LIMIT) launchTimings.delete(oldest);
};

const sendLaunchTiming = (client: Client) => {
  // Older WebKit can give an isolated page another ID than its navigation reported. The page asks right
  // after its launch, so the newest unclaimed timing is its own.
  const key = launchTimings.has(client.id) ? client.id : [...launchTimings.keys()].at(-1);
  const entry = key === undefined ? undefined : launchTimings.get(key);
  if (key !== undefined && entry && postServiceWorkerLog(client, entry, true)) launchTimings.delete(key);
};

const NETWORK_TIMED_OUT = Symbol("network-timed-out");

type NavigationFetch = {
  // The whole body of a 2xx answer that was not redirected, once it has arrived. Undefined for any other outcome.
  body: Promise<ArrayBuffer | undefined>;
  fetching: Promise<Response>;
  // Settles once the request and its runtime cache write are over. A failure is logged, never thrown.
  finished: Promise<void>;
  headers: Promise<void>;
};

const preloadResponseOf = (event: unknown) =>
  (event as { preloadResponse?: Promise<Response | undefined> } | undefined)?.preloadResponse;

// The one network request for a navigation: the browser's preload when it has one, else a fetch.
const startNavigationFetch = (request: Request, event: unknown): NavigationFetch => {
  let headersArrived: () => void = () => undefined;
  let bodyStarted: (body: Promise<ArrayBuffer> | undefined) => void = () => undefined;
  const headers = new Promise<void>((resolve) => {
    headersArrived = resolve;
  });
  const body = new Promise<ArrayBuffer | undefined>((resolve) => {
    bodyStarted = resolve;
  });
  const fetching = fetchAndUpdateCache(request, {
    // The raw response keeps `redirected`, which re-wrapping with isolation headers loses. Reading the
    // body here means the race does not wait for the cache write.
    onHeaders: (response) => {
      bodyStarted(response.ok && !response.redirected ? response.clone().arrayBuffer() : undefined);
      headersArrived();
    },
    preload: preloadResponseOf(event),
  });
  const finished = fetching.then(
    () => undefined,
    (err: unknown) => {
      logServiceWorker("navigation network response unavailable", { error: formatError(err) });
      bodyStarted(undefined);
    },
  );
  return { body: body.catch(() => undefined), fetching, finished, headers };
};

// The timeout covers the time to the response headers only. Once they arrive, the body download and
// cache write are awaited without a limit.
const fetchWithNavigationTimeout = async (network: NavigationFetch, request: Request, url: URL, event: unknown) => {
  const { fetching, headers } = network;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof NETWORK_TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(NETWORK_TIMED_OUT), NAVIGATION_NETWORK_TIMEOUT_MS);
  });
  try {
    // A fetch that fails before its headers must surface here, not wait out the timer.
    const first = await Promise.race([headers.then(() => undefined), fetching.then(() => undefined), timeout]);
    if (first !== NETWORK_TIMED_OUT) return await awaitNetworkDocument(fetching, event);
    const cached = await matchExactCachedNavigation(request, url);
    if (!cached) return await awaitNetworkDocument(fetching, event);
    // The fetch keeps running so it still refreshes the runtime cache; its outcome no longer matters here.
    const refresh = fetching.then(
      () => undefined,
      () => undefined,
    );
    waitUntilEvent(event, refresh);
    logServiceWorker("navigation network timed out; serving cached copy", { url: url.href });
    recordDocumentSource(event, { network: false });
    return cached;
  } finally {
    clearTimeout(timer);
  }
};

// A precached page needs every file it names cached, because the host drops old files.
// `built` is the page as the host sends it, and `served` is this worker's answer.
const matchCompleteOfflineNavigation = async (url: URL) => {
  const startedAt = performance.now();
  const built = await matchBuiltNavigation(url);
  if (!built) return undefined;
  const pageReadAt = performance.now();
  if (!(await isOfflineCopyComplete())) return undefined;
  const checkedAt = performance.now();
  const credentialless = await ensureCoepModeHydrated();
  const page = await rerootNavigation(url, built.clone());
  if (!page) return undefined;
  return {
    built,
    served: withCrossOriginIsolationHeaders(page, credentialless) || page,
    timings: { checkMs: Math.round(checkedAt - pageReadAt), pageReadMs: Math.round(pageReadAt - startedAt) },
  };
};

// Races the network against a complete precached page without waiting once the cache is ready.
// Production documents have no ETag and an unstable Last-Modified, so bodies are compared.
const respondToTopLevelNavigation = async (request: Request, url: URL, event: unknown) => {
  const startedAt = performance.now();
  const network = startNavigationFetch(request, event);
  const race: { body?: ArrayBuffer; isNetworkSettled: boolean } = { isNetworkSettled: false };
  void network.body.then((body) => {
    race.body = body;
    race.isNetworkSettled = true;
  });
  const precached = await matchCompleteOfflineNavigation(url);
  if (!precached) return await fetchWithNavigationTimeout(network, request, url, event);
  const isNewerDeploy =
    race.body && !bytesEqual(new Uint8Array(race.body), new Uint8Array(await precached.built.arrayBuffer()));
  if (isNewerDeploy) return await awaitNetworkDocument(network.fetching, event);
  if (!race.isNetworkSettled) {
    logServiceWorker("navigation served from the offline copy before the network answered", { url: url.href });
  }
  waitUntilEvent(event, network.finished);
  recordDocumentSource(event, { network: false });
  recordLaunchTiming(event, {
    ...precached.timings,
    receivedAt: Math.round(performance.timeOrigin + startedAt),
    serveMs: Math.round(performance.now() - startedAt),
    // Counts from the worker's own start, so a small value means a cold launch.
    workerAgeMs: Math.round(startedAt),
  });
  return precached.served;
};

registerRoute(
  ({ request, url }) => shouldUseNetworkFirst(request, url),
  async ({ event, request, url }) => {
    const isNavigation = isTopLevelNavigation(request, url);
    if (isNavigation) {
      const newPageClientId = getResultingClientId(event);
      waitUntilEvent(
        event,
        Promise.all([
          removeOutgoingBuildFilesWithoutTabs(newPageClientId),
          deleteEmulatorJsDownloadDatabasesOnce(newPageClientId),
        ]),
      );
    }
    try {
      if (!isNavigation || requestPrefersMarkdown(request)) {
        return await fetchAndUpdateCache(request, { preload: isNavigation ? preloadResponseOf(event) : undefined });
      }
      return await respondToTopLevelNavigation(request, url, event);
    } catch (err) {
      const cachedResponse = await matchCachedResponse(request, url);
      recordDocumentSource(event, { network: false });
      logServiceWorker("network-first request failed", {
        cached: Boolean(cachedResponse),
        error: formatError(err),
        mode: request.mode,
        url: url.href,
      });
      return cachedResponse || Response.error();
    }
  },
);

const BUILD_INFO_FILE = "build-info.js";

const serveBuildInfo = async ({ event, request }: { event: unknown; request: Request }) => {
  const clientId = (event as { clientId?: string } | undefined)?.clientId ?? "";
  if (!networkDocumentClients.delete(clientId)) {
    const precached = await matchPrecache(BUILD_INFO_FILE);
    if (precached) return precached;
  }
  try {
    return await fetch(request);
  } catch (err) {
    logServiceWorker("build info request failed", { error: formatError(err) });
    return (await matchPrecache(BUILD_INFO_FILE)) || Response.error();
  }
};

const emulatorJsRelativePath = (pathname: string): string | null => {
  if (!pathname.startsWith(EMULATORJS_DATA_PATH_PREFIX)) return null;
  try {
    return decodeURIComponent(pathname.slice(EMULATORJS_DATA_PATH_PREFIX.length));
  } catch {
    return null;
  }
};

const expectedEmulatorJsStamp = (pathname: string): string | undefined => {
  if (pathname === EMULATORJS_MANIFEST_PATH) return EMULATORJS_REVISION;
  const relativePath = emulatorJsRelativePath(pathname);
  return relativePath ? EMULATORJS_FILES[relativePath] : undefined;
};

// `maximumFileSizeToCacheInBytes` below governs only the precache. Runtime
// EmulatorJS assets use this dedicated cache and are intentionally unaffected.
const serveEmulatorJsAsset = async ({ request, url }: { request: Request; url: URL }) => {
  const credentialless = await ensureCoepModeHydrated();
  const generation = offlineCopyPolicy.token();
  const cache = await caches.open(EMULATORJS_CACHE_NAME);
  const expectedStamp = expectedEmulatorJsStamp(url.pathname);
  // EmulatorJS adds a `v` query to cores and reports. The offline copy stores each file without one, and the
  // SHA-256 stamp already tells versions apart.
  const cacheUrl = new URL(url.pathname, url.origin).href;
  const cachedResponse = await cache.match(cacheUrl);
  if (cachedResponse && (!expectedStamp || cachedResponse.headers.get(EMULATORJS_SHA256_HEADER) === expectedStamp)) {
    return withCrossOriginIsolationHeaders(cachedResponse, credentialless) || cachedResponse;
  }

  const assetRequest = toCredentiallessNoCorsRequest(request, credentialless);
  let fetchedResponse = await fetchForInteractive(assetRequest);
  // The manifest's stamp is a revision of the whole set, not a digest of the manifest.
  const lockedSha256 = url.pathname === EMULATORJS_MANIFEST_PATH ? undefined : expectedStamp;
  let isLockedCopy = fetchedResponse.ok && offlineCopyRequestedEnabled;
  if (isLockedCopy && lockedSha256 && !(await matchesSha256(fetchedResponse.clone(), lockedSha256))) {
    logServiceWorker("emulatorjs file does not match its locked sha256, downloading again", { url: cacheUrl });
    fetchedResponse = await fetchForInteractive(assetRequest, { cache: "reload" });
    isLockedCopy = fetchedResponse.ok && (await matchesSha256(fetchedResponse.clone(), lockedSha256));
    if (!isLockedCopy) logServiceWorker("emulatorjs file still does not match, not cached", { url: cacheUrl });
  }
  if (isLockedCopy) {
    await writeIfRoom(() =>
      offlineCopyPolicy.write(
        async () =>
          cacheWithDownloadLog(
            cache,
            cacheUrl,
            withEmulatorJsSha256(await withMeasuredEncodedSize(request.url, fetchedResponse.clone()), expectedStamp),
            logServiceWorker,
          ),
        generation,
      ),
    );
  }
  return withCrossOriginIsolationHeaders(fetchedResponse, credentialless) || fetchedResponse;
};

const isStaleEmulatorJsEntry = async (cache: Cache, request: Request, markerUrl: string): Promise<boolean> => {
  const url = new URL(request.url);
  if (request.url === markerUrl) {
    const stored = await cache.match(request);
    return (await stored?.text()) !== EMULATORJS_REVISION;
  }
  if (url.pathname === EMULATORJS_MANIFEST_PATH) {
    const stored = await cache.match(request);
    return stored?.headers.get(EMULATORJS_SHA256_HEADER) !== EMULATORJS_REVISION;
  }
  const relativePath = emulatorJsRelativePath(url.pathname);
  if (!relativePath) return false;
  const expectedSha256 = EMULATORJS_FILES[relativePath];
  if (!expectedSha256 || url.search) return true;
  const stored = await cache.match(request);
  return stored?.headers.get(EMULATORJS_SHA256_HEADER) !== expectedSha256;
};

/**
 * Remove only EmulatorJS cache entries whose SHA-256 changed, that were removed from the lockfile, or that an
 * older worker stored a second time under a URL with a query.
 */
const cleanEmulatorJsCache = async () => {
  if (Object.keys(EMULATORJS_FILES).length === 0) return;
  const cache = await caches.open(EMULATORJS_CACHE_NAME);
  const markerUrl = new URL(EMULATORJS_COMPLETE_MARKER_PATH, self.registration.scope).href;
  let removed = 0;
  for (const request of await cache.keys()) {
    if (!(await isStaleEmulatorJsEntry(cache, request, markerUrl))) continue;
    await cache.delete(request);
    removed += 1;
  }
  logServiceWorker("cleaned stale emulatorjs cache entries", { removed });
};

registerRoute(({ request, url }) => isEmulatorJsAssetRequest(request, url), serveEmulatorJsAsset);

/* Every pack now enters the same cache through the background warm-up, an
   explicit group install, or an on-demand single-pack fetch during an identify
   run. Identify requests MUST stay local once cached. The checksum router
   (`identify-checksum-routes.bin`), the title index
   (`identify-title-index.json`), the game ID index
   (`identify-serial-index.json`), the ROM hack links
   (`identify-rom-hack-links.json`) and the cheat shards
   (`identify-cheats-<slug>.json`) are members of their platform's group and
   take the same path. */
const isIdentifyPackRequest = (url: URL) =>
  url.origin === self.location.origin &&
  /\/assets\/identify-(?:.*\.(?:pack|bin)|cheats-.*\.json|(?:title-index|serial-index|rom-hack-links)\.json)$/u.test(
    url.pathname,
  );

// Use a low-priority fetch hint for background traffic; the browser decides whether to honor it.
const fetchForWarmup = (input: Request | string, init?: RequestInit) =>
  fetchWithDownloadLog(input, { ...init, priority: "low" } as RequestInit, logServiceWorker);
const fetchForInteractive = (input: Request | string, init?: RequestInit) =>
  fetchWithDownloadLog(input, init, logServiceWorker);

const deferredPrecache = createDeferredPrecache({
  entries: DEFERRED_MANIFEST,
  cacheName: DEFERRED_CACHE_NAME,
  scope: self.registration.scope,
  download: fetchForWarmup,
  policy: offlineCopyPolicy,
  selectEntries: docsImagePolicy.selectEntries,
  log: logServiceWorker,
});

// Workbox installs these files once. The page-paced pump restores them after a user removes and later enables the copy.
const corePrecache = createDeferredPrecache({
  entries: INITIAL_MANIFEST.map((entry) => (typeof entry === "string" ? { url: entry } : entry)),
  cacheName: PRECACHE_NAME,
  scope: self.registration.scope,
  download: fetchForWarmup,
  policy: offlineCopyPolicy,
  log: logServiceWorker,
});

// Whether this worker's whole offline copy is cached: the core precache and every deferred entry.
// The memo spares a navigation the cache listing and clears whenever the answer can change.
let offlineCopyCompleteness: Promise<boolean> | undefined;
// Set only by a probe that resolved true and is still the current memo. A probe in flight across an
// invalidation cannot revive a stale answer.
let offlineCopyKnownComplete = false;
const invalidateOfflineCopyCompleteness = () => {
  offlineCopyCompleteness = undefined;
  offlineCopyKnownComplete = false;
};

// The browser stops this worker between launches, which loses the memo. The marker keeps
// the answer. A launch with a matching marker serves the page before any listing.
const completenessMarker = createOfflineCompletenessMarker({
  cacheName: OFFLINE_POLICY_CACHE_NAME,
  policy: offlineCopyPolicy,
  requiredKeys: async () => (await Promise.all([corePrecache.requiredKeys(), deferredPrecache.requiredKeys()])).flat(),
  scope: self.registration.scope,
});

const listOfflineCopyComplete = async () => {
  const token = completenessMarker.token();
  const startedAt = performance.now();
  const [core, deferred] = await Promise.all([corePrecache.isComplete(), deferredPrecache.isComplete()]);
  const complete = core && deferred;
  logServiceWorker(
    "offline copy files listed",
    { complete, durationMs: Math.round(performance.now() - startedAt) },
    "info",
  );
  // Best effort, and never awaited by a navigation. Without the marker the next launch lists the files again.
  const recorded = (complete ? completenessMarker.store(token) : completenessMarker.clear()).catch((err: unknown) =>
    logServiceWorker("offline copy marker not updated", { error: formatError(err) }),
  );
  return { complete, recorded };
};

// Lists the files on a worker's first pump, which clears a marker that outlived them. After an
// incomplete answer, it waits until the copy is ready to list again.
let offlineCopyVerification: "complete" | "incomplete" | undefined;
// For callers about to remove files. The next pump then checks,
// and stores the marker again if the copy is complete.
const forgetOfflineCopyMarker = async () => {
  offlineCopyVerification = undefined;
  await completenessMarker.clear();
};
const verifyOfflineCopy = async ({ ready }: { ready: boolean }) => {
  if (!offlineCopyRequestedEnabled || offlineCopyVerification === "complete") return;
  if (offlineCopyVerification === "incomplete" && !ready) return;
  try {
    const { complete, recorded } = await listOfflineCopyComplete();
    offlineCopyVerification = complete ? "complete" : "incomplete";
    await recorded;
  } catch (err) {
    logServiceWorker("offline copy verification failed", { error: formatError(err) });
  }
};

const isOfflineCopyComplete = () => {
  if (!offlineCopyRequestedEnabled) return Promise.resolve(false);
  if (offlineCopyCompleteness) return offlineCopyCompleteness;
  const probe: Promise<boolean> = (async () =>
    (await completenessMarker.matches()) || (await listOfflineCopyComplete()).complete)().then(
    (complete) => {
      if (complete && offlineCopyCompleteness === probe) offlineCopyKnownComplete = true;
      return complete;
    },
    (err: unknown) => {
      logServiceWorker("offline copy completeness check failed", { error: formatError(err) });
      return false;
    },
  );
  offlineCopyCompleteness = probe;
  return probe;
};

registerRoute(
  ({ request, url }) => request.method === "GET" && deferredPrecache.has(url.href),
  async ({ url }) => {
    const credentialless = await ensureCoepModeHydrated();
    // A serve only adds files, so a copy known complete stays complete.
    const response = await deferredPrecache.serve(url.href).finally(() => {
      if (!offlineCopyKnownComplete) invalidateOfflineCopyCompleteness();
    });
    return withCrossOriginIsolationHeaders(response, credentialless) || response;
  },
);

// Activation deletes the outgoing build's files this build lacks. Open tabs still load them.
// Only hashed files are kept: a revisioned file's URL serves this build's copy.
const keepOutgoingBuildFiles = async () => {
  const incoming = new Set(
    PRECACHE_MANIFEST.map(
      (entry) => new URL(typeof entry === "string" ? entry : entry.url, self.registration.scope).href,
    ),
  );
  const outgoing = await caches.open(OUTGOING_BUILD_CACHE_NAME);
  let kept = 0;
  for (const cacheName of [PRECACHE_NAME, DEFERRED_CACHE_NAME]) {
    const cache = await caches.open(cacheName);
    for (const request of await cache.keys()) {
      const url = new URL(request.url);
      if (url.searchParams.has("__WB_REVISION__") || incoming.has(url.href)) continue;
      const response = await cache.match(request);
      if (!response) continue;
      await outgoing.put(request, response);
      kept += 1;
    }
  }
  logServiceWorker("kept the outgoing build's files for its open tabs", { files: kept });
};

const OUTGOING_BUILD_CLEANUP_WAIT_MS = 5000;
const OUTGOING_BUILD_CLEANUP_POLL_MS = 250;

type OtherTabScope = {
  /** Also count same-origin tabs this worker does not control, such as another app's. */
  includeUncontrolled: boolean;
};

const hasOtherWindowClient = async (newPageClientId: string | undefined, { includeUncontrolled }: OtherTabScope) =>
  (await self.clients.matchAll({ includeUncontrolled, type: "window" })).some(
    (client) => client.id !== newPageClientId,
  );

// A reloading tab stays a window client until its new page commits. Wait for the new page to be
// the only window client. Resolves to false when another tab stays open.
const waitForOtherTabsToClose = async (
  newPageClientId: string | undefined,
  tabScope: OtherTabScope,
): Promise<boolean> => {
  const giveUpAt = Date.now() + OUTGOING_BUILD_CLEANUP_WAIT_MS;
  while (await hasOtherWindowClient(newPageClientId, tabScope)) {
    if (Date.now() >= giveUpAt) return false;
    await new Promise((resolve) => setTimeout(resolve, OUTGOING_BUILD_CLEANUP_POLL_MS));
  }
  return true;
};

const removeOutgoingBuildFilesWithoutTabs = async (newPageClientId: string | undefined) => {
  if (!(await caches.has(OUTGOING_BUILD_CACHE_NAME))) return;
  if (!(await waitForOtherTabsToClose(newPageClientId, { includeUncontrolled: false }))) {
    logServiceWorker("kept outgoing build files; another tab is still open");
    return;
  }
  // Tabs on the outgoing build also read the packs its own table lists.
  await offlineWarmup.removeOutdatedIdentifyPacks();
  if (await caches.delete(OUTGOING_BUILD_CACHE_NAME))
    logServiceWorker("removed outgoing build files; no other tab runs them");
};

// Download copies the player does not use. `EmulatorJS-Cache` never expires while the player keeps that cache off.
// `EmulatorJS-states` holds the user's save states and MUST NOT be listed here.
const EMULATORJS_DOWNLOAD_DATABASES = ["EmulatorJS-core", "EmulatorJS-bios", "EmulatorJS-roms", "EmulatorJS-Cache"];
// Change this URL when the list changes, so browsers rerun the cleanup.
const EMULATORJS_DATABASES_DELETED_URL = new URL(
  "/__rom-weaver-emulatorjs-databases-deleted-2__",
  self.registration.scope,
).href;

const deleteDatabase = (name: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onblocked = () => reject(new Error(`${name} is open in another page.`));
    request.onerror = () => reject(request.error ?? new Error(`${name} could not be deleted.`));
  });

// Runs once per browser. It MUST NOT run while another same-origin tab is open: a delete that
// waits for an open player also blocks every later open.
const deleteEmulatorJsDownloadDatabasesOnce = async (newPageClientId: string | undefined) => {
  try {
    const policyCache = await caches.open(OFFLINE_POLICY_CACHE_NAME);
    if (await policyCache.match(EMULATORJS_DATABASES_DELETED_URL)) return;
    const existingNames = new Set((await indexedDB.databases()).map(({ name }) => name));
    const staleNames = EMULATORJS_DOWNLOAD_DATABASES.filter((name) => existingNames.has(name));
    if (staleNames.length > 0) {
      if (!(await waitForOtherTabsToClose(newPageClientId, { includeUncontrolled: true }))) return;
      await Promise.all(staleNames.map(deleteDatabase));
    }
    await policyCache.put(EMULATORJS_DATABASES_DELETED_URL, new Response("true"));
    logServiceWorker("deleted emulatorjs download databases", { names: staleNames });
  } catch (error) {
    logServiceWorker("emulatorjs download databases were not deleted", { error: formatError(error) });
  }
};

// A BIOS that ships with its core is an EmulatorJS file named `<core>-bios.bin`; the others are in `emulatorjs/bios/`.
const isCoreBiosUrl = (url: URL) =>
  isSameOriginRequest(url) &&
  url.pathname.startsWith(EMULATORJS_DATA_PATH_PREFIX) &&
  url.pathname.endsWith("-bios.bin");

const isBundledBiosUrl = (url: URL) =>
  url.pathname.startsWith(new URL("emulatorjs/bios/", self.registration.scope).pathname) &&
  deferredPrecache.has(url.href);

const matchOfflineBios = async (url: URL) =>
  isCoreBiosUrl(url) ? (await caches.open(EMULATORJS_CACHE_NAME)).match(url.href) : deferredPrecache.match(url.href);

// EmulatorJS sends HEAD for a BIOS before downloading it, and stalls
// startup when that HEAD fails or returns an error status. Answer from the
// offline copy; when the file is not cached and the network cannot answer, an
// empty 200 sends it on to the GET, which reports the error.
registerRoute(
  ({ request, url }) => request.method === "HEAD" && (isCoreBiosUrl(url) || isBundledBiosUrl(url)),
  async ({ request, url }) => {
    const credentialless = await ensureCoepModeHydrated();
    const cached = await matchOfflineBios(url);
    let response = cached
      ? new Response(null, { headers: cached.headers, status: cached.status, statusText: cached.statusText })
      : await fetch(request).catch((err: unknown) => {
          logServiceWorker("BIOS HEAD request failed", { error: formatError(err), url: url.href });
          return undefined;
        });
    if (!response?.ok) {
      if (response) logServiceWorker("BIOS HEAD request failed", { status: response.status, url: url.href });
      response = new Response(null, { status: 200 });
    }
    return withCrossOriginIsolationHeaders(response, credentialless) || response;
  },
  "HEAD",
);

const offlineWarmup = createOfflineWarmup({
  emulatorJsCacheName: EMULATORJS_CACHE_NAME,
  emulatorJsFiles: EMULATORJS_FILES,
  emulatorJsVersion: __EMULATORJS_VERSION__,
  fetchForWarmup,
  // On-demand pack serves and settings-triggered installs block a waiting
  // user, so they fetch without the low-priority hint.
  fetchForInteractive,
  identifyOptionalCacheName: IDENTIFY_OPTIONAL_CACHE_NAME,
  identifyOptionalGroups: __IDENTIFY_OPTIONAL_PACK_GROUPS__,
  // Removing the offline copy keeps this cache, and the warm-up's reset clears the start.
  installStartCacheName: OFFLINE_POLICY_CACHE_NAME,
  log: logServiceWorker,
  policy: offlineCopyPolicy,
  precacheState,
  precacheVersion: PRECACHE_VERSION,
  scope: self.registration.scope,
});

let appPumpChain: Promise<unknown> = Promise.resolve();
let appPumpGeneration = 0;
let offlineCopyRequestedEnabled = true;
let coreRefillNeeded = true;
// A waiting update activates once this worker stops, and each page request restarts it. This reply
// ends the page's loop until the update takes control. It omits the ready state, which can download.
const UPDATE_WAITING_REPLY = { enabled: false, ready: false };

/**
 * Downloads one round of app files, the core ones first, and reports its progress.
 * Resolves to whether there was anything to download.
 */
const pumpAppFiles = async (
  onInterim: (progress: unknown) => void,
  shouldContinue: () => boolean,
): Promise<boolean> => {
  const baseline = await offlineWarmup.getReadyState();
  if (coreRefillNeeded) corePrecache.setSizes(await loadPrecacheSizes());
  let coreCachedBytes = coreRefillNeeded ? (await corePrecache.state()).cachedBytes : 0;
  let deferredCachedBytes = baseline.deferredCachedBytes ?? 0;
  const baseCachedBytes = baseline.cachedBytes - coreCachedBytes - deferredCachedBytes;
  const progress = createOfflineProgressReporter(
    async () =>
      offlineWarmup.installProgress.record({
        ...baseline,
        cachedBytes: Math.min(baseline.totalBytes, baseCachedBytes + coreCachedBytes + deferredCachedBytes),
        deferredCachedBytes,
        ready: false,
        phase: "precache",
      }),
    onInterim,
    (error) => logServiceWorker("offline progress failed", { error: formatError(error) }),
  );
  const cacheRefresh = createCoalescedRefresh(
    async () => {
      const state = await offlineWarmup.getReadyState();
      baseline.cachedFiles = state.cachedFiles;
      baseline.pendingUnits = state.pendingUnits;
      baseline.transferredBytes = state.transferredBytes;
      baseline.transferBytesIncomplete = state.transferBytesIncomplete;
      await progress.update(true);
    },
    (error) => logServiceWorker("offline cache progress failed", { error: formatError(error) }),
  );
  const onCached = cacheRefresh.request;
  let downloaded: boolean;
  try {
    downloaded = coreRefillNeeded
      ? await corePrecache.runNextBatch(
          (cachedBytes) => {
            coreCachedBytes = cachedBytes;
            void progress.update();
          },
          onCached,
          shouldContinue,
        )
      : false;
    if (!downloaded && shouldContinue()) {
      coreRefillNeeded = false;
      downloaded = await deferredPrecache.runNextBatch(
        (cachedBytes) => {
          deferredCachedBytes = cachedBytes;
          void progress.update();
        },
        onCached,
        shouldContinue,
      );
    }
  } finally {
    // Interim messages MUST finish before the final reply closes the page's subscription.
    await cacheRefresh.settled();
    await progress.flush();
  }
  return downloaded;
};

const pumpOfflineFiles = (onInterim: (progress: unknown) => void, identifyGroupIds?: string[]) => {
  // A pause MUST stop refilling both active pumps and pumps waiting for cache reads.
  const generation = appPumpGeneration;
  const process = async () => {
    const enabled = await offlineCopyPolicy.isEnabled();
    if (generation !== appPumpGeneration || !offlineCopyRequestedEnabled || !enabled) {
      return {
        ...(await offlineWarmup.installProgress.attach(await offlineWarmup.getReadyState())),
        enabled: await offlineCopyPolicy.isEnabled(),
        ready: false,
      };
    }
    // Automatic identify requests on data saver must not refill the app or
    // emulator caches before reaching the requested group.
    if (identifyGroupIds) return offlineWarmup.runNextUnit(onInterim, identifyGroupIds);
    const shouldContinue = () =>
      generation === appPumpGeneration && offlineCopyRequestedEnabled && !self.registration.waiting;
    const downloaded = await pumpAppFiles(onInterim, shouldContinue);
    if (!downloaded && shouldContinue()) return offlineWarmup.runNextUnit(onInterim);
    return offlineWarmup.installProgress.record({
      ...(await offlineWarmup.getReadyState()),
      detail: null,
      unit: "app-files",
      unitLoadedBytes: null,
      unitTotalBytes: null,
      phase: "precache",
    });
  };
  const processUnlessUpdateWaiting = async () => {
    if (self.registration.waiting) return UPDATE_WAITING_REPLY;
    let ready = false;
    let progress: Awaited<ReturnType<typeof process>>;
    try {
      progress = await process();
      ready = progress.ready === true;
    } finally {
      // A failed download MUST NOT skip this: its file is the one the marker wrongly covers.
      await verifyOfflineCopy({ ready });
    }
    return self.registration.waiting ? UPDATE_WAITING_REPLY : progress;
  };
  const pump = appPumpChain
    .then(processUnlessUpdateWaiting, processUnlessUpdateWaiting)
    .finally(invalidateOfflineCopyCompleteness);
  appPumpChain = pump.catch(() => undefined);
  return pump;
};

const clearFileEntriesExcept = async (cacheName: string, keepUrl: string) => {
  const cache = await caches.open(cacheName);
  for (const request of await cache.keys()) {
    if (request.url !== keepUrl) await cache.delete(request);
  }
};

const removeOfflineCopyFiles = async () => {
  await forgetOfflineCopyMarker();
  const names = await caches.keys();
  for (const name of names) {
    if (name === OFFLINE_POLICY_CACHE_NAME) continue;
    if (name === RUNTIME_CACHE_NAME) {
      await clearFileEntriesExcept(name, COEP_MODE_URL);
    } else if (name === IDENTIFY_OPTIONAL_CACHE_NAME) {
      await clearFileEntriesExcept(name, new URL("/__rom-weaver-identify-wanted__", self.registration.scope).href);
    } else if (name === PRECACHE_NAME || name.startsWith(MANAGED_CACHE_PREFIX)) {
      await caches.delete(name);
    }
  }
  invalidateOfflineCopyCompleteness();
  deferredPrecache.reset();
  corePrecache.reset();
  coreRefillNeeded = true;
  offlineWarmup.reset();
  precacheTransferSizes.clear();
  precacheIncomingBytes.clear();
};

let offlineCopyTransition: Promise<unknown> = Promise.resolve();
const setOfflineCopyEnabled = (enabled: boolean, docImageFormat?: "avif" | "webp") => {
  if (!enabled) appPumpGeneration += 1;
  offlineCopyRequestedEnabled = enabled;
  invalidateOfflineCopyCompleteness();
  const transition = offlineCopyTransition.then(async () => {
    if (enabled && docImageFormat && (await docsImagePolicy.setFormat(docImageFormat))) {
      logServiceWorker("offline documentation image format selected", { format: docImageFormat });
      appPumpGeneration += 1;
      // Entries change with the format, so drop the memo now and again after the cleanup.
      invalidateOfflineCopyCompleteness();
      await appPumpChain;
      await forgetOfflineCopyMarker();
      await deferredPrecache.cleanup();
      invalidateOfflineCopyCompleteness();
    }
    const wasEnabled = await offlineCopyPolicy.isEnabled();
    await offlineCopyPolicy.setEnabled(enabled);
    if (!enabled) await removeOfflineCopyFiles();
    else if (!wasEnabled) coreRefillNeeded = true;
    const state = await offlineWarmup.getReadyState();
    return { action: "offline-copy-state", ...state, enabled, ready: enabled && state.ready };
  });
  offlineCopyTransition = transition.catch(() => undefined);
  return transition;
};

const isNetworkFailure = (err: unknown): boolean =>
  err instanceof TypeError || (err instanceof DOMException && err.name === "AbortError");

// Packs are no longer precached, but a build installed before that change may
// still hold them there, so the precache is still consulted first.
const serveIdentifyPack = async ({ request }: { request: Request }) => {
  const precached = await matchPrecache(request.url);
  if (precached) return precached;
  try {
    return await offlineWarmup.serveOptionalIdentifyPack(request);
  } catch (err) {
    logServiceWorker("optional identify pack request failed", { error: formatError(err), url: request.url });
    // The page MUST be able to tell offline from a failed or invalid pack. A
    // rejected fetch (network or abort) stays a network error; an HTTP status,
    // checksum, or pack-table failure reaches the page as a non-OK response.
    if (isNetworkFailure(err)) return Response.error();
    return new Response(err instanceof Error ? err.message : String(err), {
      status: 502,
      statusText: "Identify pack unavailable",
    });
  }
};

registerRoute(({ url }) => isIdentifyPackRequest(url), serveIdentifyPack);

logServiceWorker("script initialized", {
  emulatorJsCacheName: EMULATORJS_CACHE_NAME,
  emulatorJsVersion: __EMULATORJS_VERSION__,
  coepCredentialless,
  precacheName: PRECACHE_NAME,
  precacheVersion: PRECACHE_VERSION,
  runtimeCacheName: RUNTIME_CACHE_NAME,
});

// The pack table is baked into this script, while the page reads a no-cache
// identify index. A worker that outlived a data revision therefore verifies
// packs against digests the origin no longer serves, and the only symptom is
// an unavailable database. Print the table's revision next to the index
// revision the page logs, so that skew is one comparison rather than a guess.
const IDENTIFY_PACK_TABLE = __IDENTIFY_OPTIONAL_PACK_GROUPS__.flatMap((group) =>
  group.packs.map((pack) => `${pack.url}:${pack.sha256}`),
);
crypto.subtle
  .digest("SHA-256", new TextEncoder().encode(IDENTIFY_PACK_TABLE.join("\n")))
  .then((digest) => {
    logServiceWorker("identify pack table", {
      packs: IDENTIFY_PACK_TABLE.length,
      revision: [...new Uint8Array(digest)]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("")
        .slice(0, 16),
    });
  })
  .catch((error: unknown) => logServiceWorker("identify pack table digest failed", { error: formatError(error) }));

keepResourceTimingsRecording(self);
observeDownloadTimings(logServiceWorker);
// Registered before the precache route, which would answer build-info.js cache-first for every page.
registerRoute(
  ({ request, url }) =>
    request.method === "GET" && isSameOriginRequest(url) && scopePath(url.pathname) === `/${BUILD_INFO_FILE}`,
  serveBuildInfo,
);

const isHashedFileRequest = (url: URL) => isSameOriginRequest(url) && scopePath(url.pathname).startsWith("/assets/");
const isListedByThisBuild = (url: URL) => getCacheKeyForURL(url.href) !== undefined || deferredPrecache.has(url.href);

// Only the network can serve a file with no kept copy. The page never sees a worker script or
// WebAssembly file fail to load, so it is told here.
const fetchOutgoingBuildFile = async (request: Request) => {
  const announceMissing = () => postToWindowClients({ action: "build-file-missing", url: request.url });
  const response = await fetch(request).catch(async (error: unknown) => {
    await announceMissing();
    throw error;
  });
  if (!response.ok) await announceMissing();
  return response;
};

// Unlisted hashed files come from a tab still running an outgoing build.
// Registered after the identify pack route, whose files sit in the same folder.
registerRoute(
  ({ request, url }) => request.method === "GET" && isHashedFileRequest(url) && !isListedByThisBuild(url),
  async ({ request }) => {
    const credentialless = await ensureCoepModeHydrated();
    const kept = await caches.match(request, { cacheName: OUTGOING_BUILD_CACHE_NAME });
    logServiceWorker("outgoing build file requested", { kept: Boolean(kept), url: request.url });
    const response = kept ?? (await fetchOutgoingBuildFile(request));
    return withCrossOriginIsolationHeaders(response, credentialless) || response;
  },
);

// index.html loads this deferred script ahead of the app entry, so a stalled request holds the app back.
// After the timeout, the cached copy answers. With none, the script fails and the app uses what it saved.
const HOST_SETTINGS_PATH = "/host-config/settings.js";

const serveHostSettings = async ({ event, request, url }: { event: unknown; request: Request; url: URL }) => {
  const fetching = fetchAndUpdateCache(request).catch((error: unknown) => {
    logServiceWorker("host settings request failed", { error: formatError(error) });
    return undefined;
  });
  // The fetch keeps running past the timeout, so a slow network still refreshes the cached copy.
  waitUntilEvent(event, fetching);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), NAVIGATION_NETWORK_TIMEOUT_MS);
  });
  const response = await Promise.race([fetching, timeout]);
  clearTimeout(timer);
  if (response?.ok) return response;
  return (await matchCachedResponse(request, url)) ?? response ?? Response.error();
};

registerRoute(
  ({ request, url }) =>
    request.method === "GET" && isSameOriginRequest(url) && scopePath(url.pathname) === HOST_SETTINGS_PATH,
  serveHostSettings,
);

addPlugins([precachePlugin]);
precacheAndRoute(INITIAL_MANIFEST, { ignoreURLParametersMatching: [/^sha256$/] });
cleanupOutdatedCaches();

self.addEventListener("install", (event) => {
  installStartedAt = performance.now();
  precacheInstalledCount = 0;
  precacheInstallFailed = false;
  // Existing complete entries MUST move before Workbox removes them on activation.
  event.waitUntil(runServiceWorkerPhase("migrate deferred cache", () => deferredPrecache.migrate(PRECACHE_NAME)));
  const isFirstInstall = !self.registration.active;
  // Best effort. A tab that misses a kept file falls back to the network. Then it shows the reload banner.
  if (!isFirstInstall) {
    event.waitUntil(runServiceWorkerPhase("keep outgoing build files", keepOutgoingBuildFiles).catch(() => undefined));
  }
  // Runs before workbox's async install handler touches any entry (listeners
  // fire in add order within the same task), so the plugin sees the flag.
  firstInstallInProgress = isFirstInstall;
  logServiceWorker("install event", {
    isFirstInstall,
    precacheEntries: PRECACHE_MANIFEST.length,
    precacheName: PRECACHE_NAME,
    precacheVersion: PRECACHE_VERSION,
    initialEntries: INITIAL_MANIFEST.length,
    deferredEntries: DEFERRED_MANIFEST.length,
  });
  // Open tabs keep running the build they loaded; the next page load gets this one.
  void self.skipWaiting();
});

// Lets the browser start a navigation's request while this worker wakes up. Without it, or after a
// refusal, the worker fetches the page itself.
const enableNavigationPreload = async () => {
  const preload = self.registration.navigationPreload;
  if (!preload) {
    logServiceWorker("navigation preload unavailable");
    return;
  }
  try {
    await preload.enable();
  } catch (err) {
    logServiceWorker("navigation preload could not be enabled", { error: formatError(err) });
  }
};

self.addEventListener("activate", (event) => {
  event.waitUntil(
    runServiceWorkerPhase("activate", async () => {
      await runServiceWorkerPhase("restore isolation mode", () => ensureCoepModeHydrated());
      // The previous build's marker MUST go before its files do.
      await runServiceWorkerPhase("clear offline copy marker", () => forgetOfflineCopyMarker());
      const cachesToDelete = findStaleServiceWorkerCaches(await caches.keys(), CACHE_POLICY);
      logServiceWorker("activate event; deleting stale caches", {
        cachesToDelete,
        count: cachesToDelete.length,
        emulatorJsCacheName: EMULATORJS_CACHE_NAME,
        precacheVersion: PRECACHE_VERSION,
      });
      await runServiceWorkerPhase("delete stale caches", () =>
        Promise.all(cachesToDelete.map((cacheName) => caches.delete(cacheName))),
      );
      await runServiceWorkerPhase("clear other builds' install starts", () =>
        offlineWarmup.installProgress.clearOtherBuilds(),
      );
      offlineCopyRequestedEnabled = await offlineCopyPolicy.isEnabled();
      invalidateOfflineCopyCompleteness();
      if (offlineCopyRequestedEnabled) {
        await runServiceWorkerPhase("clean deferred cache", () => deferredPrecache.cleanup());
        await runServiceWorkerPhase("clean emulatorjs cache", cleanEmulatorJsCache);
      } else {
        await runServiceWorkerPhase("clear disabled offline copy", removeOfflineCopyFiles);
      }
      await runServiceWorkerPhase("enable navigation preload", enableNavigationPreload);
      await runServiceWorkerPhase("claim clients", () => self.clients.claim());
      firstInstallInProgress = false;
      precacheIncomingBytes.clear();
      logServiceWorker("activate event; clients claimed", {
        coepCredentialless,
        precacheName: PRECACHE_NAME,
        runtimeCacheName: RUNTIME_CACHE_NAME,
      });
    }),
  );
});

const REPLY_HEARTBEAT_INTERVAL_MS = 2_000;
const REPLY_KEEPALIVE_ACTION = "offline-warmup-keepalive";

/** Replies with the settled `work`, posting a keepalive at once and then every 2 s until then. */
const replyWithHeartbeat = (replyTo: (response: unknown) => void, work: Promise<unknown>): Promise<void> => {
  const sendKeepalive = () => {
    try {
      replyTo({ action: REPLY_KEEPALIVE_ACTION });
    } catch {
      clearInterval(timer);
    }
  };
  const timer = setInterval(sendKeepalive, REPLY_HEARTBEAT_INTERVAL_MS);
  sendKeepalive();
  return work
    .finally(() => {
      clearInterval(timer);
    })
    .then((response) => {
      replyTo(response);
    });
};

type MessageReplies = {
  replyTo: (response: unknown) => void;
  settleReply: (work: Promise<unknown>) => void;
};

const createMessageReplies = (event: ExtendableMessageEvent): MessageReplies => {
  const replyTo = (response: unknown) => {
    if (event.ports?.[0]) event.ports[0].postMessage(response);
    else if (event.source && "postMessage" in event.source) event.source.postMessage(response);
  };
  // Pages from older builds never ask for keepalives: they read any message
  // other than an interim as the final reply.
  const settleReply = (work: Promise<unknown>) =>
    event.waitUntil(event.data.keepalive === true ? replyWithHeartbeat(replyTo, work) : work.then(replyTo));
  return { replyTo, settleReply };
};

const updateCoepMode = (event: ExtendableMessageEvent) => {
  const credentialless = event.data.value !== false;
  logServiceWorker("message received; updating COEP mode", { coepCredentialless: credentialless });
  // Persist durably (and keep the worker alive until written) so the choice survives a restart.
  event.waitUntil(persistCoepMode(credentialless));
};

const updateOfflineCopyEnabled = (event: ExtendableMessageEvent, { settleReply }: MessageReplies) => {
  const update = (async () => {
    const { enabled, docImageFormat } = event.data;
    if (typeof enabled !== "boolean") throw new Error("Offline copy enabled value must be a boolean");
    return setOfflineCopyEnabled(
      enabled,
      docImageFormat === "avif" || docImageFormat === "webp" ? docImageFormat : undefined,
    );
  })().catch((error) => ({
    action: "offline-copy-state-failed",
    error: formatError(error),
  }));
  settleReply(update);
};

const startPump = (event: ExtendableMessageEvent, { replyTo, settleReply }: MessageReplies) => {
  // Interim byte-level events stream over the same reply port while the
  // unit downloads. The final "offline-warmup-progress" message ends the pump.
  const identifyGroupIds = Array.isArray(event.data.identifyGroupIds)
    ? event.data.identifyGroupIds.filter((id: unknown): id is string => typeof id === "string")
    : undefined;
  const pump = pumpOfflineFiles(
    (interim) => replyTo({ action: "offline-warmup-interim", ...(interim as Record<string, unknown>) }),
    identifyGroupIds,
  )
    .then((progress) => ({ action: "offline-warmup-progress", ...progress }))
    .catch((error) => ({ action: "offline-warmup-failed", error: formatError(error) }));
  settleReply(pump);
};

// The worker may have written log lines before a page subscribes. Nobody could
// take them, so the page asks for the backlog on connect.
const flushLogsToPage = (event: ExtendableMessageEvent) => {
  if (event.source && "id" in event.source) sendLaunchTiming(event.source as Client);
  event.waitUntil(flushServiceWorkerLogs());
};

const bumpWarmupPriority = (event: ExtendableMessageEvent) => {
  const target = event.data.target;
  if (target?.kind === "emulatorjs") offlineWarmup.bumpPriority({ kind: "emulatorjs" });
  else if (target?.kind === "identify-groups" && Array.isArray(target.groupIds)) {
    offlineWarmup.bumpPriority({
      kind: "identify-groups",
      groupIds: target.groupIds.filter((id: unknown): id is string => typeof id === "string"),
    });
  }
};

const replyWithReadyState = ({ settleReply }: MessageReplies) => {
  const query = offlineCopyPolicy
    .isEnabled()
    .then(async (enabled) => ({
      enabled,
      state: await offlineWarmup.installProgress.attach(await offlineWarmup.getReadyState()),
    }))
    .then(({ enabled, state }) => ({
      action: "offline-ready-state",
      ...state,
      enabled,
      ready: enabled && state.ready,
    }))
    .catch((error) => ({ action: "offline-ready-state-failed", error: formatError(error) }));
  settleReply(query);
};

const replyWithCachedFiles = (event: ExtendableMessageEvent, { replyTo }: MessageReplies) => {
  // Measuring sizes reads every cached body. That can outlive the client's
  // reply deadline on a full offline set. Throttled interim heartbeats reset
  // that deadline the same way warm-up download progress does.
  let lastHeartbeat = 0;
  const query = offlineWarmup
    .getCachedFiles(() => {
      const now = Date.now();
      if (now - lastHeartbeat < 200) return;
      lastHeartbeat = now;
      replyTo({ action: "offline-warmup-interim" });
    })
    .then((files) => ({ action: "offline-cached-files", files }))
    .catch((error) => ({ action: "offline-cached-files-failed", error: formatError(error) }));
  event.waitUntil(query.then(replyTo));
};

/**
 * Reports cached emulator files whose bytes differ from the lock, then drops the whole emulator cache so the next
 * start downloads it again. The cache stays when the server cannot be reached, so offline play is not lost.
 */
const repairEmulatorJsCache = async () => {
  const cache = await caches.open(EMULATORJS_CACHE_NAME);
  const mismatched: string[] = [];
  let checked = 0;
  for (const request of await cache.keys()) {
    const relativePath = emulatorJsRelativePath(new URL(request.url).pathname);
    const expected = relativePath ? EMULATORJS_FILES[relativePath] : undefined;
    const stored = expected ? await cache.match(request) : undefined;
    if (!(relativePath && expected && stored)) continue;
    checked += 1;
    if (!(await matchesSha256(stored, expected))) mismatched.push(relativePath);
  }
  const probe = await fetch(new URL(EMULATORJS_MANIFEST_PATH, self.location.origin).href, { cache: "no-store" }).catch(
    (error: unknown) => {
      logServiceWorker("emulatorjs repair cannot reach the server", { error: formatError(error) });
      return undefined;
    },
  );
  const cleared = probe?.ok === true && (await caches.delete(EMULATORJS_CACHE_NAME));
  // The warm-up queue counts the deleted files as held until it is rebuilt.
  if (cleared) offlineWarmup.reset();
  logServiceWorker("repaired emulatorjs cache", { checked, cleared, mismatched });
  return { checked, cleared, mismatched };
};

const replyWithEmulatorJsRepair = ({ settleReply }: MessageReplies) => {
  const repair = repairEmulatorJsCache()
    .then((report) => ({ action: "emulatorjs-repaired", ...report }))
    .catch((error) => ({ action: "emulatorjs-repair-failed", error: formatError(error) }));
  settleReply(repair);
};

const replyWithIdentifyGroupState = (event: ExtendableMessageEvent, { replyTo }: MessageReplies) => {
  const query = offlineWarmup
    .getIdentifyGroupState()
    .then((groups) => ({ action: "identify-pack-group-state", groups }))
    .catch((error) => ({ action: "identify-pack-group-state-failed", error: formatError(error) }));
  event.waitUntil(query.then(replyTo));
};

const updateIdentifyGroupWanted = (event: ExtendableMessageEvent, { replyTo }: MessageReplies) => {
  const groupId = typeof event.data.groupId === "string" ? event.data.groupId : "";
  const update = offlineWarmup
    .setIdentifyGroupWanted(groupId, event.data.wanted === true)
    .then((groups) => ({ action: "identify-pack-group-state", groups }))
    .catch((error) => ({ action: "identify-pack-group-state-failed", error: formatError(error) }));
  event.waitUntil(update.then(replyTo));
};

const installRequestedIdentifyGroup = (event: ExtendableMessageEvent, { replyTo }: MessageReplies) => {
  const groupId = typeof event.data.groupId === "string" ? event.data.groupId : "";
  const install = offlineWarmup
    .installIdentifyGroup(groupId)
    .then((result) => ({ action: "identify-pack-group-installed", ...result }))
    .catch((error) => ({
      action: "identify-pack-group-install-failed",
      error: formatError(error),
      id: groupId,
    }));
  event.waitUntil(install.then(replyTo));
};

const replyWithCacheVersion = ({ replyTo }: MessageReplies) => {
  const response = {
    action: "service-worker-cache-version",
    buildVersion: APP_BUILD_VERSION,
    precacheId: PRECACHE_ID,
    precacheName: PRECACHE_NAME,
    precacheVersion: PRECACHE_VERSION,
  };

  logServiceWorker("message received; reporting cache version", response);
  replyTo(response);
};

self.addEventListener("message", (event) => {
  if (!event.data) return;
  const replies = createMessageReplies(event);
  switch (event.data.action) {
    case COI_COEP_CREDENTIALLESS_ACTION:
      return updateCoepMode(event);
    case "offline-warmup-pause":
      appPumpGeneration += 1;
      logServiceWorker("offline app downloads paused; draining active files");
      return;
    case "set-offline-copy-enabled":
      return updateOfflineCopyEnabled(event, replies);
    case "offline-warmup-pump":
      return startPump(event, replies);
    case "flush-service-worker-log":
      return flushLogsToPage(event);
    case "offline-warmup-bump":
      return bumpWarmupPriority(event);
    case "get-offline-ready-state":
      return replyWithReadyState(replies);
    case "get-offline-cached-files":
      return replyWithCachedFiles(event, replies);
    case "repair-emulatorjs-cache":
      return replyWithEmulatorJsRepair(replies);
    case "get-identify-pack-group-state":
      return replyWithIdentifyGroupState(event, replies);
    case "set-identify-pack-group-wanted":
      return updateIdentifyGroupWanted(event, replies);
    case "install-identify-pack-group":
      return installRequestedIdentifyGroup(event, replies);
    case "get-service-worker-cache-version":
      return replyWithCacheVersion(replies);
    default:
      return;
  }
});
