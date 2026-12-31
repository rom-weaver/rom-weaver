/**
 * Fetch layer for URL-session sources. Downloads stream into OPFS and the
 * resulting disk-backed `File` enters the same pipeline as dropped files.
 * Cross-origin hosts must allow CORS; a blocked fetch surfaces as
 * `RemoteFetchError` with kind `blocked` so the UI can explain the host
 * requirement.
 */

import { browserVfs } from "../../platform/browser/workflow-runtime-vfs-cleanup.ts";
import { registerBrowserSourceCleanup } from "../../storage/browser/browser-source-primitives.ts";
import { normalizeVirtualFileName, truncateToUtf8Bytes } from "../../storage/shared/file-name-normalization.ts";
import { joinVfsPath } from "../../storage/vfs/path.ts";
import { createVfsPathId } from "../../storage/vfs/path-id.ts";
import { createLogger } from "../logging.ts";

const logger = createLogger("remote-fetch");

const DEFAULT_FILE_NAME = "download.bin";
/** Hard guard against unbounded remote storage consumption. */
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024 * 1024;
const OPFS_WRITE_CHUNK_SIZE = 8 * 1024 * 1024;
/** Under the common 255-byte name limit, with room for the suffixes of extracted files such as ` (Track 01).bin`. */
const STORED_NAME_MAX_BYTES = 200;
/** The extension the engine detects a format by, with `.tar` kept for `.tar.gz` and its siblings. */
const STORED_NAME_EXTENSION_REGEX = /(\.tar)?\.[^.]{1,16}$/i;

type RemoteFetchErrorKind = "blocked" | "http" | "too-large" | "aborted";

class RemoteFetchError extends Error {
  readonly kind: RemoteFetchErrorKind;
  readonly url: string;
  readonly status: number | null;

  constructor(kind: RemoteFetchErrorKind, url: string, message: string, status: number | null = null) {
    super(message);
    this.name = "RemoteFetchError";
    this.kind = kind;
    this.url = url;
    this.status = status;
  }
}

type RemoteFetchProgress = {
  loadedBytes: number;
  totalBytes: number | null;
};

type FetchRemoteFileOptions = {
  /** Sent as the `Authorization` header, for a server that the visitor signed in to. */
  authorization?: string;
  /** Fallback name when neither Content-Disposition nor the URL tail has one. */
  fallbackFileName?: string;
  maxBytes?: number;
  onProgress?: (progress: RemoteFetchProgress) => void;
  signal?: AbortSignal;
};

type RemoteFile = {
  cleanup: () => Promise<void>;
  file: File;
  filePath: string;
  finalUrl: string;
};

function fileNameFromContentDisposition(header: string | null): string | null {
  if (!header) return null;
  const starMatch = /filename\*\s*=\s*(?:utf-8''|UTF-8'')?([^;]+)/.exec(header);
  if (starMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(starMatch[1].trim().replace(/^"|"$/g, ""));
      if (decoded) return decoded;
    } catch {
      // fall through to the plain filename= form
    }
  }
  const plainMatch = /filename\s*=\s*"?([^";]+)"?/.exec(header);
  const plain = plainMatch?.[1]?.trim();
  return plain || null;
}

function fileNameFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const tail = parsed.pathname.split("/").filter(Boolean).at(-1);
    if (!tail) return null;
    try {
      return decodeURIComponent(tail);
    } catch {
      return tail;
    }
  } catch {
    return null;
  }
}

function sanitizeFileName(name: string): string {
  const sanitized = name.replace(/[/\\]/g, "-").trim();
  return sanitized || DEFAULT_FILE_NAME;
}

/** The on-disk name for a download. The engine reads the format and the output names from it. */
function toStoredFileName(fileName: string): string {
  const normalizedName = normalizeVirtualFileName(fileName, DEFAULT_FILE_NAME);
  // Trimming can leave a dot segment, such as `..` from `_..`, which is not a file name.
  const safeName = /^\.+$/.test(normalizedName) ? DEFAULT_FILE_NAME : normalizedName;
  const textEncoder = new TextEncoder();
  if (textEncoder.encode(safeName).byteLength <= STORED_NAME_MAX_BYTES) return safeName;
  const extension = STORED_NAME_EXTENSION_REGEX.exec(safeName)?.[0] ?? "";
  const stem = safeName.slice(0, safeName.length - extension.length);
  return `${truncateToUtf8Bytes(stem, STORED_NAME_MAX_BYTES - textEncoder.encode(extension).byteLength)}${extension}`;
}

/** Fetch and check the status, turning the two network failure shapes into typed errors. */
async function openRemoteResponse(
  url: string,
  signal: AbortSignal | undefined,
  authorization?: string,
): Promise<Response> {
  let response: Response;
  try {
    const headers = authorization ? { Authorization: authorization } : undefined;
    response = await fetch(url, { cache: "no-store", credentials: "omit", headers, mode: "cors", signal });
  } catch (error) {
    if (signal?.aborted) throw new RemoteFetchError("aborted", url, "download aborted");
    // A TypeError from fetch() is the CORS/network-failure shape.
    throw new RemoteFetchError(
      "blocked",
      url,
      `the host did not allow the download (CORS or network failure): ${String(error)}`,
    );
  }
  if (!response.ok) {
    throw new RemoteFetchError("http", url, `download failed with HTTP ${response.status}`, response.status);
  }
  return response;
}

/** The declared body size, or null when the header is missing or unusable. */
function readDeclaredLength(response: Response): number | null {
  const raw = response.headers.get("content-length");
  const parsed = raw === null ? Number.NaN : Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function resolveRemoteFileName(response: Response, url: string, fallbackFileName: string | undefined): string {
  return sanitizeFileName(
    fileNameFromContentDisposition(response.headers.get("content-disposition")) ??
      fileNameFromUrl(response.url || url) ??
      fallbackFileName ??
      "download.bin",
  );
}

/**
 * Coalesces network chunks into OPFS writes. The buffer grows toward the write
 * limit rather than starting there, so a small download never allocates a full
 * chunk, and a flush lands only on the limit or at the end of the stream.
 */
function createRemoteChunkWriter(input: {
  assertNotAborted: () => void;
  filePath: string;
  maxBytes: number;
  totalBytes: number | null;
}) {
  const { assertNotAborted, filePath, totalBytes } = input;
  const writeBufferLimit = Math.max(1, Math.min(OPFS_WRITE_CHUNK_SIZE, input.maxBytes));
  let writeBuffer: Uint8Array | undefined;
  let bufferedBytes = 0;
  let writtenBytes = 0;

  const flush = async () => {
    if (!(writeBuffer && bufferedBytes)) return;
    assertNotAborted();
    await browserVfs.write(filePath, writeBuffer.subarray(0, bufferedBytes), { fileOffset: writtenBytes });
    writtenBytes += bufferedBytes;
    bufferedBytes = 0;
    assertNotAborted();
  };

  const grow = (requiredBytes: number) => {
    if (writeBuffer && writeBuffer.byteLength >= requiredBytes) return;
    const initialSize = totalBytes === null ? requiredBytes : Math.min(totalBytes, writeBufferLimit);
    const nextSize = Math.min(
      writeBufferLimit,
      Math.max(requiredBytes, initialSize, writeBuffer ? writeBuffer.byteLength * 2 : 0),
    );
    const next = new Uint8Array(nextSize);
    if (writeBuffer && bufferedBytes) next.set(writeBuffer.subarray(0, bufferedBytes));
    writeBuffer = next;
  };

  const append = async (value: Uint8Array) => {
    let sourceOffset = 0;
    while (sourceOffset < value.byteLength) {
      if (writeBuffer && bufferedBytes === writeBuffer.byteLength && writeBuffer.byteLength === writeBufferLimit) {
        await flush();
      }
      grow(Math.min(writeBufferLimit, bufferedBytes + value.byteLength - sourceOffset));
      const availableBytes = (writeBuffer?.byteLength || 0) - bufferedBytes;
      const copyBytes = Math.min(availableBytes, value.byteLength - sourceOffset);
      writeBuffer?.set(value.subarray(sourceOffset, sourceOffset + copyBytes), bufferedBytes);
      bufferedBytes += copyBytes;
      sourceOffset += copyBytes;
      if (bufferedBytes === writeBufferLimit) await flush();
    }
  };

  return { append, flush };
}

/**
 * Read the body to completion. The size check runs before buffering so an
 * oversized download cancels the stream rather than being written and discarded.
 */
async function drainResponseBody(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  bufferChunk: (value: Uint8Array) => Promise<void>,
  readLoadedBytes: () => number,
  maxBytes: number,
  url: string,
) {
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    if (!value) continue;
    if (readLoadedBytes() + value.byteLength > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new RemoteFetchError("too-large", url, `download exceeded the ${maxBytes} byte limit`);
    }
    await bufferChunk(value);
  }
}

async function fetchRemoteFile(url: string, options: FetchRemoteFileOptions = {}): Promise<RemoteFile> {
  const { authorization, fallbackFileName, maxBytes = DEFAULT_MAX_BYTES, onProgress, signal } = options;
  logger.debug(`fetching remote file: ${url}`);
  const response = await openRemoteResponse(url, signal, authorization);
  const totalBytes = readDeclaredLength(response);
  if (totalBytes !== null && totalBytes > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new RemoteFetchError("too-large", url, `download is ${totalBytes} bytes (limit ${maxBytes})`);
  }
  const fileName = resolveRemoteFileName(response, url, fallbackFileName);

  // One directory per download keeps equal names apart, and removing it removes the file.
  const directoryPath = joinVfsPath(browserVfs.rootPath, "remote-fetch", createVfsPathId());
  const filePath = joinVfsPath(directoryPath, toStoredFileName(fileName));
  let loadedBytes = 0;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    await browserVfs.truncate(filePath, 0);
    const assertNotAborted = () => {
      if (signal?.aborted) throw new RemoteFetchError("aborted", url, "download aborted");
    };
    const writer = createRemoteChunkWriter({ assertNotAborted, filePath, maxBytes, totalBytes });
    const flush = writer.flush;
    const bufferNetworkChunk = async (value: Uint8Array) => {
      assertNotAborted();
      const nextLoadedBytes = loadedBytes + value.byteLength;
      if (nextLoadedBytes > maxBytes) {
        throw new RemoteFetchError("too-large", url, `download exceeded the ${maxBytes} byte limit`);
      }
      loadedBytes = nextLoadedBytes;
      onProgress?.({ loadedBytes, totalBytes });
      await writer.append(value);
    };
    const body = response.body;
    if (body) {
      reader = body.getReader();
      await drainResponseBody(reader, bufferNetworkChunk, () => loadedBytes, maxBytes, url);
    } else {
      // Compatibility fallback for fetch implementations without a ReadableStream body.
      // This branch must materialize the response once, but still stores the retained file in OPFS.
      await bufferNetworkChunk(new Uint8Array(await response.arrayBuffer()));
    }
    await flush();
    assertNotAborted();
    const storedFile = await browserVfs.getFile?.(filePath);
    if (!storedFile) throw new Error(`Remote download was not stored in browser OPFS: ${fileName}`);
    const file = new File([storedFile], fileName, {
      type: response.headers.get("content-type") || storedFile.type || "application/octet-stream",
    });
    // Keep the public File shape expected by drop routing while letting worker staging reuse the OPFS
    // path directly instead of registering another virtual file view of the same bytes.
    Object.defineProperty(file, "filePath", { value: filePath });
    const cleanup = registerBrowserSourceCleanup(file, () => browserVfs.remove(directoryPath));
    logger.debug(`fetched remote file: ${url} (${loadedBytes} bytes as ${fileName})`);
    return {
      cleanup,
      file,
      filePath,
      finalUrl: response.url || url,
    };
  } catch (error) {
    await reader?.cancel().catch(() => undefined);
    await browserVfs.remove(directoryPath).catch(() => undefined);
    if (signal?.aborted && !(error instanceof RemoteFetchError)) {
      throw new RemoteFetchError("aborted", url, "download aborted");
    }
    throw error;
  }
}

type RemoteFetchEntry = {
  url: string;
  fallbackFileName?: string;
  onProgress?: (progress: RemoteFetchProgress) => void;
};

/**
 * Fetch several sources concurrently; the first hard failure aborts the rest.
 */
async function fetchRemoteFiles(entries: readonly RemoteFetchEntry[], signal?: AbortSignal): Promise<RemoteFile[]> {
  if (signal?.aborted) {
    throw new RemoteFetchError("aborted", entries[0]?.url || "", "download aborted");
  }
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  signal?.addEventListener("abort", onOuterAbort, { once: true });
  try {
    const downloads = entries.map((entry) =>
      fetchRemoteFile(entry.url, {
        fallbackFileName: entry.fallbackFileName,
        onProgress: entry.onProgress,
        signal: controller.signal,
      }),
    );
    try {
      return await Promise.all(downloads);
    } catch (error) {
      controller.abort();
      const settled = await Promise.allSettled(downloads);
      await Promise.all(
        settled.map((result) => (result.status === "fulfilled" ? result.value.cleanup() : Promise.resolve())),
      );
      throw error;
    }
  } finally {
    signal?.removeEventListener("abort", onOuterAbort);
  }
}

export type { RemoteFetchEntry, RemoteFetchErrorKind, RemoteFile };
export { fetchRemoteFile, fetchRemoteFiles, openRemoteResponse, RemoteFetchError };
