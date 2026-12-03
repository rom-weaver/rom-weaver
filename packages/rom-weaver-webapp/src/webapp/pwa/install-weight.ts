/**
 * A file's share of the offline install progress. Downloads are mostly brotli
 * compressed, so the percentage is weighted by the bytes a file costs to
 * download (`transferSizeBytes`, recorded by the build) rather than by its
 * stored size (`sizeBytes`). Older manifests and the dev server carry only
 * `sizeBytes`, which then stands in for the weight.
 */
type InstallWeighted = { sizeBytes?: number; transferSizeBytes?: number };

/** Progress weight of a whole file; undefined when the build recorded neither size. */
const installWeight = (file: InstallWeighted): number | undefined => file.transferSizeBytes ?? file.sizeBytes;

/**
 * Weight credited for `loadedBytes` of a file received so far. Progress counts
 * decoded bytes, so the share of the file's decoded size that has arrived
 * scales the weight. Never more than the weight.
 */
const installCredit = (file: InstallWeighted, loadedBytes: number): number => {
  const weight = installWeight(file) ?? 0;
  const decodedBytes = file.sizeBytes ?? 0;
  if (weight <= 0 || loadedBytes <= 0) return 0;
  if (decodedBytes <= 0) return Math.min(weight, loadedBytes);
  return Math.min(weight, Math.floor((loadedBytes * weight) / decodedBytes));
};

/**
 * Wraps a decoded-byte delta callback so it receives weight deltas for `file`,
 * for one download. Passes undefined through.
 */
const weightedByteProgress = (
  file: InstallWeighted,
  onBytes: ((delta: number) => void) | undefined,
): ((delta: number) => void) | undefined => {
  if (!onBytes) return undefined;
  let loadedBytes = 0;
  let credited = 0;
  return (delta) => {
    loadedBytes += delta;
    const next = installCredit(file, loadedBytes);
    if (next > credited) onBytes(next - credited);
    credited = Math.max(credited, next);
  };
};

export type { InstallWeighted };
export { installCredit, installWeight, weightedByteProgress };
