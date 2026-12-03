type OfflineInstallCounts = {
  cachedBytes: number;
  cachedFiles?: number;
  totalBytes: number;
  totalFiles?: number;
};

/**
 * Fraction of the install from which the file count paces the percentage. The
 * last bytes are often many small files, and byte progress alone sits at 99%
 * while they download.
 */
const FILE_PACED_TAIL_START = 0.9;

/**
 * Whole percent of an incomplete offline install, capped at 99; null when no total is known.
 * Bytes pace it until {@link FILE_PACED_TAIL_START}; the share of files cached paces the rest.
 * Entry counts alone are the fallback when no byte total is known.
 */
const offlineInstallPercent = ({ cachedBytes, cachedFiles = 0, totalBytes, totalFiles }: OfflineInstallCounts) => {
  const wholePercent = (fraction: number) => Math.min(99, Math.floor(fraction * 100));
  const hasFileTotal = typeof totalFiles === "number" && totalFiles > 0;
  const fileFraction = hasFileTotal ? cachedFiles / totalFiles : null;
  if (totalBytes <= 0) return fileFraction === null ? null : wholePercent(fileFraction);
  const byteFraction = cachedBytes / totalBytes;
  if (fileFraction === null) return wholePercent(byteFraction);
  return wholePercent(Math.min(byteFraction, FILE_PACED_TAIL_START + (1 - FILE_PACED_TAIL_START) * fileFraction));
};

export { offlineInstallPercent };
