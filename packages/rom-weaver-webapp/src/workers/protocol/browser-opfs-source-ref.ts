import { emitTraceLog } from "../../lib/logging.ts";
import { isAppleMobileWebKit, isWebKitDesktopSafari } from "../../platform/shared/webkit-runtime.ts";
import { getBrowserSourceBlob, getBrowserSourceHandle } from "../../storage/browser/browser-source-primitives.ts";
import {
  getNamedSource,
  getNamedSourceFileName,
  getNamedSourceSize,
} from "../../storage/shared/binary/source-file-utils.ts";
import { getBinarySourceTraceKind } from "../../storage/shared/binary/source-shared.ts";
import type { LogRecord } from "../../types/logging.ts";
import type { WorkerStorageBucket } from "../shared/worker-storage/storage-layout.ts";
import { getWorkerStorageBucketPath, WORKER_OPFS_MOUNTPOINT } from "../shared/worker-storage/storage-layout.ts";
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

const isFileLike = (source: unknown): source is File =>
  typeof File !== "undefined" && source instanceof File && typeof source.slice === "function";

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

const LEADING_DOTS_REGEX = /^\.+/;
const PATH_SEPARATOR_REGEX = /[\\/]+/g;
// Build C0/C1 control ranges with String.fromCharCode because the regex-literal lint rule forbids control bytes.
const CONTROL_FILE_CHARS_REGEX = new RegExp(
  `[${String.fromCharCode(0x00)}-${String.fromCharCode(0x1f)}${String.fromCharCode(0x7f)}-${String.fromCharCode(0x9f)}]+`,
  "g",
);
// `:` is kept: Rust reads `[md5:...]`-style tokens from the mounted file name (patch_filename_checksum.rs).
const RESERVED_FILE_CHARS_REGEX = /[*?"<>|]+/g;
const EDGE_WHITESPACE_OR_UNDERSCORES_REGEX = /^[_\s]+|[_\s]+$/g;
const TRAILING_SLASHES_REGEX = /\/+$/;
// Virtual input names remain reserved until their source references are cleaned up.
const allocatedVirtualInputPaths = new Set<string>();
const getBrowserSourceTraceKind = (source: unknown) => getBinarySourceTraceKind(source, "path-string");

const emitBrowserSourceRefTrace = (
  trace: BrowserOpfsSourceTraceContext | undefined,
  message: string,
  details?: Record<string, unknown>,
) =>
  emitTraceLog(
    {
      logLevel: trace?.logLevel,
      namespace: "runtime:browser-opfs-source-ref",
      onLog: trace?.onLog,
    },
    message,
    details || {},
  );

// One-use timing records consumed by the command trace on the page thread.
// Existing OPFS paths record zero; Blob inputs are read directly and have no staging record.
const stagedInputMsByPath = new Map<string, number>();
const recordStagedInputMs = (filePath: string, ms: number) => {
  if (filePath) stagedInputMsByPath.set(filePath, Math.max(0, Math.round(ms)));
};
const getStagedInputMs = (paths: Iterable<string>): number | undefined => {
  let total = 0;
  let found = false;
  for (const path of paths) {
    const ms = stagedInputMsByPath.get(path);
    if (typeof ms === "number") {
      total += ms;
      found = true;
      // Consume the entry: stagingMs is read back exactly once per command (to surface it on the [perf]
      // line), so the ledger must drop the record here or it grows unbounded across a long session.
      stagedInputMsByPath.delete(path);
    }
  }
  return found ? total : undefined;
};

const normalizeVirtualFileName = (fileName: string | null | undefined, fallback = "input.bin") =>
  String(fileName || fallback)
    .replace(PATH_SEPARATOR_REGEX, "_")
    .replace(CONTROL_FILE_CHARS_REGEX, "_")
    .replace(RESERVED_FILE_CHARS_REGEX, "_")
    .replace(LEADING_DOTS_REGEX, "")
    .replace(EDGE_WHITESPACE_OR_UNDERSCORES_REGEX, "") || fallback;

const splitVisibleFileName = (fileName: string) => {
  const dotIndex = fileName.lastIndexOf(".");
  if (dotIndex <= 0) return { extension: "", stem: fileName };
  return {
    extension: fileName.slice(dotIndex),
    stem: fileName.slice(0, dotIndex),
  };
};

const createVisibleCollisionFileName = (fileName: string, suffixIndex: number) => {
  if (suffixIndex <= 1) return fileName;
  const { extension, stem } = splitVisibleFileName(fileName);
  return `${stem}-${suffixIndex}${extension}`;
};

// Allocate the bare name or smallest free `name-N`. Cleanup reclaims names only
// after command handles close, so later stages reuse names safely while live
// collisions remain distinct.
const allocateVirtualInputPath = (mountPoint: string, fileName: string, pathPrefix?: string) => {
  const normalizedMountPoint = String(mountPoint || WORKER_OPFS_MOUNTPOINT).replace(TRAILING_SLASHES_REGEX, "");
  const normalizedPrefix = pathPrefix ? normalizeVirtualFileName(pathPrefix, "") : "";
  for (let suffixIndex = 1; suffixIndex < Number.MAX_SAFE_INTEGER; suffixIndex += 1) {
    const candidateName = createVisibleCollisionFileName(fileName, suffixIndex);
    const relativePath = normalizedPrefix ? `${normalizedPrefix}/${candidateName}` : candidateName;
    const candidatePath = getWorkerStorageBucketPath(normalizedMountPoint, "input", relativePath, candidateName);
    if (allocatedVirtualInputPaths.has(candidatePath)) continue;
    allocatedVirtualInputPaths.add(candidatePath);
    return candidatePath;
  }
  throw new Error(`Unable to allocate browser input path for ${fileName}`);
};

const releaseVirtualInputPath = (filePath: string) => {
  allocatedVirtualInputPaths.delete(filePath);
};

const createVirtualInputPath = (options: BrowserOpfsSourceRefOptions, fileName: string) => {
  const mountPoint = String(options.mountPoint || WORKER_OPFS_MOUNTPOINT).replace(TRAILING_SLASHES_REGEX, "");
  const normalizedFileName = normalizeVirtualFileName(fileName);
  return allocateVirtualInputPath(
    mountPoint,
    normalizedFileName,
    options.pathPrefixInPath ? options.pathPrefix : undefined,
  );
};

const getOpfsPathSize = async (
  filePath: string,
  trace?: BrowserOpfsSourceTraceContext,
): Promise<number | undefined> => {
  try {
    const handle = await getManagedOpfsFileHandle(filePath, { navigatorObject: navigator, trace });
    const file = await handle?.getFile();
    return typeof file?.size === "number" ? file.size : undefined;
  } catch {
    return undefined;
  }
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

/** Turn a file handle or Blob into the File to register, or null when the source has neither. */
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
}): Promise<{ virtualSize: number; virtualSource: File } | null> => {
  if (fileHandle) {
    const sourceFile = await fileHandle.getFile();
    const virtualSource = toFileLike(sourceFile, fileName || fallbackFileName);
    emitBrowserSourceRefTrace(trace, "using FileSystemFileHandle source", {
      fileName: sourceFile.name || fileName || fallbackFileName,
      size: sourceFile.size,
    });
    return { virtualSize: sourceFile.size, virtualSource };
  }
  if (blob) {
    const resolvedFileName = fileName || fallbackFileName;
    const virtualSource = toFileLike(blob, resolvedFileName);
    emitBrowserSourceRefTrace(trace, "using Blob source", {
      fileName: resolvedFileName,
      size: blob.size,
      sourceKind: getBrowserSourceTraceKind(blob),
    });
    return { virtualSize: blob.size, virtualSource };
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
    recordStagedInputMs(filePath, 0);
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
  const resolvedSource = await resolveVirtualSource({
    blob,
    fallbackFileName,
    fileHandle,
    fileName,
    trace: options.trace,
  });
  if (!resolvedSource) {
    emitBrowserSourceRefTrace(options.trace, "source ref unsupported", {
      directSourceKind: getBrowserSourceTraceKind(directSource),
      fallbackFileName,
      fileName,
      sourceKind: getBrowserSourceTraceKind(source),
    });
    throw new Error("Browser worker inputs must be File, Blob, FileSystemFileHandle, or OPFS path values");
  }
  const { virtualSize, virtualSource } = resolvedSource;

  const virtualFileName = normalizeVirtualFileName(fileName || fallbackFileName, fallbackFileName || "input.bin");
  const virtualPath = createVirtualInputPath(options, virtualFileName);

  // Chrome/Firefox parallelize per-thread FileReaderSync reads, while WebKit
  // serializes reads of the same File and performs better through one proxy
  // reader. Use the proxy only for WebKit inputs large enough to decode in
  // parallel; small inputs avoid its per-read SAB round trips. Preloading the
  // whole input into shared memory is faster but can OOM memory-constrained iOS.
  // OPFS-backed inputs return above and never use either Blob path.
  const inputBytes = typeof virtualSize === "number" && Number.isFinite(virtualSize) ? virtualSize : virtualSource.size;
  const useProxyHandle = isWebKitInputRuntime() && inputBytes >= PROXY_HANDLE_INPUT_MIN_BYTES;
  emitBrowserSourceRefTrace(options.trace, "registering virtual input", {
    fileName: virtualFileName,
    size: virtualSize,
    sourceKind: getBrowserSourceTraceKind(virtualSource),
    useProxyHandle,
    virtualPath,
  });
  let unregister: (() => void) | null = null;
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
    size: virtualSize,
    virtualPath,
  });
  return {
    cleanup: async () => {
      unregister?.();
      releaseVirtualInputPath(virtualPath);
    },
    fileName: virtualFileName,
    filePath: virtualPath,
    kind: "path",
    size: virtualSize,
    storageKind: "opfs",
    virtual: true,
  };
};

export { createBrowserOpfsSourceRef, getStagedInputMs, normalizeVirtualFileName };
