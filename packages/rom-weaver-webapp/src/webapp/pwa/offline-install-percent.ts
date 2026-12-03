/** Byte fraction and cached file count when an install entered its file-paced tail. */
type OfflineInstallTail = { cachedFiles: number; fraction: number };

type OfflineInstallCounts = {
  cachedBytes: number;
  cachedFiles?: number;
  fileTail?: OfflineInstallTail;
  totalBytes: number;
  totalFiles?: number;
};

/**
 * Byte fraction from which the file count paces the percentage. The last bytes
 * are often many small files, and byte progress alone sits at 99% while they
 * download.
 */
const FILE_PACED_TAIL_START = 0.9;

/**
 * Whole percent of an incomplete offline install, capped at 99; null when no total is known.
 * Bytes pace it until `fileTail` is set; from there the files cached since the tail began
 * pace the rest, and the percent never runs ahead of bytes.
 * Entry counts alone are the fallback when no byte total is known.
 */
const offlineInstallPercent = ({
  cachedBytes,
  cachedFiles = 0,
  fileTail,
  totalBytes,
  totalFiles = 0,
}: OfflineInstallCounts) => {
  const wholePercent = (fraction: number) => Math.min(99, Math.floor(fraction * 100));
  if (totalBytes <= 0) return totalFiles > 0 ? wholePercent(cachedFiles / totalFiles) : null;
  const byteFraction = cachedBytes / totalBytes;
  const tailFiles = totalFiles - (fileTail?.cachedFiles ?? totalFiles);
  if (!fileTail || tailFiles <= 0) return wholePercent(byteFraction);
  const tailFileFraction = Math.max(0, cachedFiles - fileTail.cachedFiles) / tailFiles;
  return wholePercent(Math.min(byteFraction, fileTail.fraction + (1 - fileTail.fraction) * tailFileFraction));
};

/**
 * Returns a function that adds the install's `fileTail` to a progress state, for
 * {@link offlineInstallPercent}. Every state the page is sent MUST pass through it in send
 * order: the tail starts at the byte fraction first sent at or past {@link FILE_PACED_TAIL_START},
 * so the percentage does not drop when the tail starts. It restarts when the file total
 * changes or files are evicted, and clears below the threshold.
 */
const createOfflineInstallTailTracker = () => {
  let tail: (OfflineInstallTail & { totalFiles: number }) | null = null;
  return <T extends { cachedBytes: number; cachedFiles: number; totalBytes: number; totalFiles: number }>(
    state: T,
  ): T & { fileTail?: OfflineInstallTail } => {
    const { cachedBytes, cachedFiles, totalBytes, totalFiles } = state;
    const fraction = totalBytes > 0 ? cachedBytes / totalBytes : 0;
    if (fraction < FILE_PACED_TAIL_START) {
      tail = null;
      return state;
    }
    if (!tail || tail.totalFiles !== totalFiles || cachedFiles < tail.cachedFiles) {
      tail = { cachedFiles, fraction, totalFiles };
    }
    return { ...state, fileTail: { cachedFiles: tail.cachedFiles, fraction: tail.fraction } };
  };
};

export type { OfflineInstallTail };
export { createOfflineInstallTailTracker, offlineInstallPercent };
