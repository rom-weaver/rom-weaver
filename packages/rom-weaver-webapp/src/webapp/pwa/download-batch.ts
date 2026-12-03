/**
 * Bytes one offline download round MAY grow to by taking files past its
 * file-count limit; the files within that limit count toward it. Every round costs a page round trip, an idle wait and a cache scan, so
 * many small files paced by count leave the network idle near the end of an install.
 */
const ROUND_SMALL_FILE_BYTES = 4 * 1024 * 1024;

type DownloadBatchLimits<T> = {
  /** Bytes the whole batch may grow to by taking files past `minFiles`. */
  byteBudget: number;
  /** Files the batch always takes when available, whatever their size. */
  minFiles: number;
  /** Known size in bytes, or undefined; a file of unknown size ends the batch at `minFiles`. */
  sizeOf: (item: T) => number | undefined;
};

/**
 * The next download round from `items`, in order: the first `minFiles`, then
 * following files while their known sizes keep the batch within `byteBudget`.
 */
const takeDownloadBatch = <T>(items: readonly T[], { byteBudget, minFiles, sizeOf }: DownloadBatchLimits<T>): T[] => {
  const batch = items.slice(0, minFiles);
  let batchBytes = batch.reduce((sum, item) => sum + (sizeOf(item) ?? 0), 0);
  for (const item of items.slice(minFiles)) {
    const size = sizeOf(item);
    if (size === undefined || batchBytes + size > byteBudget) break;
    batch.push(item);
    batchBytes += size;
  }
  return batch;
};

export { ROUND_SMALL_FILE_BYTES, takeDownloadBatch };
