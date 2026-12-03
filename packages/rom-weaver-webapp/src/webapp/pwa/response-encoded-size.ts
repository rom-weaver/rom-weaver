/**
 * Wire-size bookkeeping for responses the service worker stores. Every cache
 * entry should be able to report what it cost to download, and the browser
 * throws that number away: a host that compresses on the fly answers chunked
 * with no Content-Length, so the encoded size is only ever visible in the
 * Resource Timing entry, which is gone by the next page load. Stamping it onto
 * the response at download time keeps it with the cached file.
 */

/** Header carrying the on-the-wire size of a response we downloaded ourselves. */
const ENCODED_SIZE_HEADER = "x-rom-weaver-encoded-size";

const headerBytes = (response: Response, header: string): number | null => {
  const value = response.headers.get(header);
  if (value === null || value.trim() === "") return null;
  const bytes = Number(value);
  return Number.isFinite(bytes) && bytes >= 0 ? bytes : null;
};

// Status MUST read only headers to avoid loading cached bodies on every progress update.
const createCachedTransferSizeReader = () => {
  const measurements = new Map<string, Promise<number | null>>();
  const forget = (url: string) => measurements.delete(url);
  const read = (cache: Cache, url: string, decodedSize?: number): Promise<number | null> => {
    const known = measurements.get(url);
    if (known) return known;
    const measured = cache
      .match(url)
      .then((response) => {
        if (!response) {
          forget(url);
          return null;
        }
        const encoded = headerBytes(response, ENCODED_SIZE_HEADER) ?? headerBytes(response, "content-length");
        if (encoded !== null) return encoded;
        if (response.type === "opaque" || response.headers.has("content-encoding")) return null;
        return typeof decodedSize === "number" && Number.isFinite(decodedSize) && decodedSize >= 0 ? decodedSize : null;
      })
      .catch(() => {
        forget(url);
        return null;
      });
    measurements.set(url, measured);
    return measured;
  };
  return { clear: () => measurements.clear(), forget, read };
};

// Resource Timing keeps 250 entries by default and then silently records no
// more. One install fetches several hundred files through this worker, so the
// entries a measurement needs would be dropped long before the set is complete.
const RESOURCE_TIMING_BUFFER_SIZE = 1000;

/**
 * Keep Resource Timing recording for the life of the worker. Each measurement
 * is read immediately after its own fetch, so emptying a full buffer costs
 * nothing and makes room for the entries still to come.
 */
const keepResourceTimingsRecording = (scope: {
  addEventListener?: (type: string, listener: () => void) => void;
  performance?: Performance;
}) => {
  try {
    scope.performance?.setResourceTimingBufferSize?.(RESOURCE_TIMING_BUFFER_SIZE);
    scope.addEventListener?.("resourcetimingbufferfull", () => scope.performance?.clearResourceTimings?.());
  } catch {
    // Resource Timing is unavailable here; sizes fall back to the headers.
  }
};

/**
 * The newest Resource Timing entry for a just-completed request, or undefined.
 * Callers MUST have read the response body first: the entry only appears once
 * the download finishes.
 */
const latestResourceTiming = (url: string): Partial<PerformanceResourceTiming> | undefined => {
  try {
    return performance.getEntriesByName?.(url, "resource")?.at(-1) as PerformanceResourceTiming | undefined;
  } catch {
    // Resource Timing is unavailable in this worker; callers treat the request as unmeasured.
    return undefined;
  }
};

/**
 * On-the-wire bytes the browser recorded for a just-completed same-origin
 * request. Zero (its value for an unmeasured entry) and a missing entry both
 * read as unknown.
 */
const encodedSizeOf = (url: string): number | undefined => {
  const encoded = latestResourceTiming(url)?.encodedBodySize;
  return typeof encoded === "number" && encoded > 0 ? encoded : undefined;
};

/**
 * Whether the host answered a just-completed request over HTTP/2 or HTTP/3;
 * undefined when the browser does not say (no entry, or an empty `nextHopProtocol`).
 */
const isMultiplexedResponse = (url: string): boolean | undefined => {
  const protocol = latestResourceTiming(url)?.nextHopProtocol;
  if (!protocol) return undefined;
  return protocol === "h2" || protocol.startsWith("h3");
};

/** A cacheable copy of a fully read response, keeping its headers and status. */
const bufferedResponse = (source: Response, buffer: ArrayBuffer, encodedBytes?: number) => {
  const headers = new Headers(source.headers);
  if (encodedBytes !== undefined) headers.set(ENCODED_SIZE_HEADER, String(encodedBytes));
  return new Response(buffer, { headers, status: source.status, statusText: source.statusText });
};

/**
 * A response ready to cache with its wire size stamped on. Only a compressed
 * response with no Content-Length needs one: every other entry can be measured
 * from what it is stored with, so it is returned untouched rather than read
 * into memory here.
 */
const withMeasuredEncodedSize = async (url: string, response: Response): Promise<Response> => {
  if (
    response.type === "opaque" ||
    !response.body ||
    response.headers.has(ENCODED_SIZE_HEADER) ||
    response.headers.has("content-length") ||
    !response.headers.has("content-encoding")
  )
    return response;
  const buffer = await response.arrayBuffer();
  return bufferedResponse(response, buffer, encodedSizeOf(url));
};

const readWithByteProgress = async (response: Response, onBytes?: (delta: number) => void): Promise<ArrayBuffer> => {
  if (!(response.body && onBytes)) {
    const buffer = await response.arrayBuffer();
    onBytes?.(buffer.byteLength);
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        totalLength += value.byteLength;
        onBytes(value.byteLength);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const buffer = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer.buffer;
};

export {
  bufferedResponse,
  createCachedTransferSizeReader,
  ENCODED_SIZE_HEADER,
  encodedSizeOf,
  headerBytes,
  isMultiplexedResponse,
  keepResourceTimingsRecording,
  readWithByteProgress,
  withMeasuredEncodedSize,
};
