import { emitTraceLog } from "../../lib/logging.ts";
import { isAppleMobileWebKit, isWebKitDesktopSafari } from "../../platform/shared/webkit-runtime.ts";
import { getBrowserSourceBlob, getBrowserSourceHandle } from "../../storage/browser/browser-source-primitives.ts";
import {
  getNamedSource,
  getNamedSourceFileName,
  getNamedSourceSize,
} from "../../storage/shared/binary/source-file-utils.ts";
import { getBinarySourceTraceKind } from "../../storage/shared/binary/source-shared.ts";
import {
  createVisibleCollisionFileName,
  normalizeVirtualFileName,
} from "../../storage/shared/file-name-normalization.ts";
import type { LogRecord } from "../../types/logging.ts";
import type { WorkerStorageBucket } from "../shared/worker-storage/storage-layout.ts";
import { getWorkerStorageBucketPath } from "../shared/worker-storage/storage-layout.ts";
import { registerBrowserVirtualFile } from "./browser-virtual-files.ts";
import { getManagedOpfsFileHandle } from "./opfs-path.ts";

type BrowserOpfsSourceRef = {
  cleanup: () => Promise<void>;
  fileName: string;
  filePath: string;
  kind: "path";
  size?: number;
  storageKind: "opfs";
  virtual?: boolean;
};
type BrowserOpfsSourceTraceContext = {
  logLevel?: string;
  onLog?: (record: Pick<LogRecord, "details" | "level" | "message" | "namespace" | "timestamp">) => void;
};
type BrowserOpfsSourceRefOptions = {
  bucket?: WorkerStorageBucket;
  mountPoint: string;
  pathPrefix: string;
  pathPrefixInPath?: boolean;
  trace?: BrowserOpfsSourceTraceContext;
};

const isFileLike = (source: unknown): source is File => typeof File !== "undefined" && source instanceof File;

const getRecordValue = (source: unknown, key: string) =>
  source && typeof source === "object" ? (source as Record<string, unknown>)[key] : undefined;

const getStringRecordValue = (source: unknown, key: string) => {
  const value = getRecordValue(source, key);
  return typeof value === "string" && value.trim() ? value : "";
};

const toFileLike = (source: Blob, fileName: string): File => {
  if (isFileLike(source)) return source;
  if (typeof File !== "function") throw new Error("Browser worker Blob inputs require File support");
  return new File([source], fileName || "input.bin", {
    lastModified:
      typeof (source as Blob & { lastModified?: unknown }).lastModified === "number"
        ? (source as Blob & { lastModified: number }).lastModified
        : undefined,
    type: source.type || "application/octet-stream",
  });
};

// Virtual input names remain reserved until their source references are cleaned up.
const allocatedVirtualInputPaths = new Set<string>();
const getBrowserSourceTraceKind = (source: unknown) => getBinarySourceTraceKind(source, "path-string");

const emitBrowserSourceRefTrace = (
  trace: BrowserOpfsSourceTraceContext | undefined,
  message: string,
  details: Record<string, unknown>,
) =>
  emitTraceLog(
    {
      logLevel: trace?.logLevel,
      namespace: "runtime:browser-opfs-source-ref",
      onLog: trace?.onLog,
    },
    message,
    details,
  );

// One-use records of existing OPFS paths, consumed by the command trace on the page thread.
// Their staging time is zero; Blob inputs are read directly and have no staging record.
const zeroStagingPaths = new Set<string>();
const getStagedInputMs = (paths: Iterable<string>): number | undefined => {
  let found = false;
  for (const path of paths) {
    // Consume the entry: stagingMs is read back exactly once per command (to surface it on the [perf]
    // line), so the ledger must drop the record here or it grows unbounded across a long session.
    if (zeroStagingPaths.delete(path)) found = true;
  }
  return found ? 0 : undefined;
};

// Allocate the bare name or smallest free `name-N`. Cleanup reclaims names only
// after command handles close, so later stages reuse names safely while live
// collisions remain distinct.
const allocateVirtualInputPath = (mountPoint: string, fileName: string, pathPrefix?: string) => {
  const normalizedPrefix = pathPrefix ? normalizeVirtualFileName(pathPrefix, "") : "";
  const getCandidatePath = (suffixIndex: number) => {
    const candidateName = createVisibleCollisionFileName(fileName, suffixIndex);
    const relativePath = normalizedPrefix ? `${normalizedPrefix}/${candidateName}` : candidateName;
    return getWorkerStorageBucketPath(mountPoint, relativePath, candidateName);
  };
  let suffixIndex = 1;
  let candidatePath = getCandidatePath(suffixIndex);
  // Each live path can take only one candidate, so one step per live path always reaches a free one.
  for (const _livePath of allocatedVirtualInputPaths) {
    if (!allocatedVirtualInputPaths.has(candidatePath)) break;
    suffixIndex += 1;
    candidatePath = getCandidatePath(suffixIndex);
  }
  allocatedVirtualInputPaths.add(candidatePath);
  return candidatePath;
};

const releaseVirtualInputPath = (filePath: string) => {
  allocatedVirtualInputPaths.delete(filePath);
};

const createVirtualInputPath = (options: BrowserOpfsSourceRefOptions, fileName: string) => {
  const normalizedFileName = normalizeVirtualFileName(fileName);
  return allocateVirtualInputPath(
    options.mountPoint,
    normalizedFileName,
    options.pathPrefixInPath ? options.pathPrefix : undefined,
  );
};

const getOpfsPathSize = async (
  filePath: string,
  trace?: BrowserOpfsSourceTraceContext,
): Promise<number | undefined> => {
  const handle = await getManagedOpfsFileHandle(filePath, {
    navigatorObject: globalThis.navigator,
    trace,
  }).catch(() => undefined);
  const file = await handle?.getFile().catch(() => undefined);
  return file?.size;
};

// At/above this size a WebKit input is decoded multi-threaded, so the per-thread fast path contends and
// the single-reader OPFS proxy wins; below it the input is effectively single-threaded (a patch, a small
// ROM) with no contention, so the fast path's lower per-read overhead wins even on Safari. Disc images -
// the multi-threaded case the proxy targets - are far larger. See the use site in createBrowserOpfsSourceRef.
const PROXY_HANDLE_INPUT_MIN_BYTES = 64 * 1024 * 1024;

// WebKit (desktop Safari + every iOS/iPadOS browser) serializes concurrent FileReaderSync reads of one
// File at the file layer, so the per-thread fast path stalls there; such inputs read through the OPFS
// proxy worker instead. Primitives are shared with isMobileSafariLike via platform/shared/webkit-runtime.ts;
// this site's desktop-Safari exclusion set (Edg/OPR/SamsungBrowser) deliberately differs and INCLUDES
// desktop Safari, so it is composed from isWebKitDesktopSafari, not isSafariBrowser.
const isWebKitInputRuntime = () => {
  const nav = typeof navigator === "object" ? navigator : null;
  // An empty user agent selects the non-WebKit path even if platform and touch detection match.
  if (!nav?.userAgent) return false;
  const environment = { maxTouchPoints: nav.maxTouchPoints, platform: nav.platform, userAgent: nav.userAgent };
  return isAppleMobileWebKit(environment) || isWebKitDesktopSafari(environment);
};

const getSourceFilePath = (directSource: unknown, source: unknown): string =>
  (typeof directSource === "string" && directSource.trim() ? directSource : "") ||
  getStringRecordValue(directSource, "filePath") ||
  getStringRecordValue(source, "filePath");

/** Turn a file handle or Blob into the File to register. Return null when the source has neither. */
const resolveVirtualSource = async ({
  blob,
  fallbackFileName,
  fileHandle,
  fileName,
  trace,
}: {
  blob: ReturnType<typeof getBrowserSourceBlob>;
  fallbackFileName: string;
  fileHandle: ReturnType<typeof getBrowserSourceHandle>;
  fileName: string;
  trace: BrowserOpfsSourceTraceContext | undefined;
}): Promise<File | null> => {
  if (fileHandle) {
    const sourceFile = await fileHandle.getFile();
    const virtualSource = toFileLike(sourceFile, fileName || fallbackFileName);
    emitBrowserSourceRefTrace(trace, "using FileSystemFileHandle source", {
      fileName: sourceFile.name || fileName || fallbackFileName,
      size: sourceFile.size,
    });
    return virtualSource;
  }
  if (blob) {
    const resolvedFileName = fileName || fallbackFileName;
    const virtualSource = toFileLike(blob, resolvedFileName);
    emitBrowserSourceRefTrace(trace, "using Blob source", {
      fileName: resolvedFileName,
      size: blob.size,
      sourceKind: getBrowserSourceTraceKind(blob),
    });
    return virtualSource;
  }
  return null;
};

const createBrowserOpfsSourceRef = async (
  source: unknown,
  fallbackFileName: string,
  options: BrowserOpfsSourceRefOptions,
): Promise<BrowserOpfsSourceRef> => {
  const directSource = getNamedSource(source as Parameters<typeof getNamedSource>[0]);
  const fileName = getNamedSourceFileName(source as Parameters<typeof getNamedSource>[0], {
    fallback: fallbackFileName,
  });
  const sizeHint = getNamedSourceSize(source as Parameters<typeof getNamedSourceSize>[0]);
  emitBrowserSourceRefTrace(options.trace, "create source ref started", {
    directSourceKind: getBrowserSourceTraceKind(directSource),
    fallbackFileName,
    fileName,
    pathPrefix: options.pathPrefix,
    sizeHint,
    sourceKind: getBrowserSourceTraceKind(source),
  });
  const filePath = getSourceFilePath(directSource, source);
  if (filePath) {
    emitBrowserSourceRefTrace(options.trace, "[perf] using existing OPFS path source (no staging needed)", {
      fileName,
      filePath,
      sizeHint,
      stagingMs: 0,
    });
    zeroStagingPaths.add(filePath);
    return {
      cleanup: async () => undefined,
      fileName,
      filePath,
      kind: "path",
      size: sizeHint ?? (await getOpfsPathSize(filePath, options.trace)),
      storageKind: "opfs",
    };
  }
  const fileHandle = getBrowserSourceHandle(directSource) || getBrowserSourceHandle(source);
  const blob = getBrowserSourceBlob(directSource) || getBrowserSourceBlob(source);
  const virtualSource = await resolveVirtualSource({
    blob,
    fallbackFileName,
    fileHandle,
    fileName,
    trace: options.trace,
  });
  if (!virtualSource) {
    emitBrowserSourceRefTrace(options.trace, "source ref unsupported", {
      directSourceKind: getBrowserSourceTraceKind(directSource),
      fallbackFileName,
      fileName,
      sourceKind: getBrowserSourceTraceKind(source),
    });
    throw new Error("Browser worker inputs must be File, Blob, FileSystemFileHandle, or OPFS path values");
  }

  const virtualFileName = normalizeVirtualFileName(fileName || fallbackFileName, fallbackFileName || "input.bin");
  const virtualPath = createVirtualInputPath(options, virtualFileName);

  // Chrome/Firefox parallelize per-thread FileReaderSync reads, while WebKit
  // serializes reads of the same File and performs better through one proxy
  // reader. Use the proxy only for WebKit inputs large enough to decode in
  // parallel; small inputs avoid its per-read SAB round trips. Preloading the
  // whole input into shared memory is faster but can OOM memory-constrained iOS.
  // OPFS-backed inputs return above and never use either Blob path.
  const useProxyHandle = isWebKitInputRuntime() && virtualSource.size >= PROXY_HANDLE_INPUT_MIN_BYTES;
  emitBrowserSourceRefTrace(options.trace, "registering virtual input", {
    fileName: virtualFileName,
    size: virtualSource.size,
    sourceKind: getBrowserSourceTraceKind(virtualSource),
    useProxyHandle,
    virtualPath,
  });
  let unregister: () => void;
  try {
    unregister = registerBrowserVirtualFile({
      path: virtualPath,
      source: virtualSource,
      trace: options.trace,
      useProxyHandle,
    });
  } catch (error) {
    releaseVirtualInputPath(virtualPath);
    throw error;
  }
  emitBrowserSourceRefTrace(options.trace, "registered virtual input", {
    fileName: virtualFileName,
    size: virtualSource.size,
    virtualPath,
  });
  return {
    cleanup: async () => {
      unregister();
      releaseVirtualInputPath(virtualPath);
    },
    fileName: virtualFileName,
    filePath: virtualPath,
    kind: "path",
    size: virtualSource.size,
    storageKind: "opfs",
    virtual: true,
  };
};

export { createBrowserOpfsSourceRef, getStagedInputMs, normalizeVirtualFileName };
