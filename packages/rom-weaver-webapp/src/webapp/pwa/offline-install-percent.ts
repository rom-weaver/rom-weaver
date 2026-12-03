/** Install fraction and cached file count when an install entered its file-paced tail. */
type OfflineInstallTail = { cachedFiles: number; fraction: number };

type OfflineInstallCounts = {
  cachedBytes: number;
  cachedFiles?: number;
  fileTail?: OfflineInstallTail;
  totalBytes: number;
  totalFiles?: number;
};

/**
 * Bytes each file counts for on top of its download size, for the request round
 * trip and cache write it costs whatever its size. Without it, an install of many
 * small files reads as nearly done long before it is.
 */
const PER_FILE_INSTALL_BYTES = 16 * 1024;

/** Share of the install's weight cached: download bytes plus {@link PER_FILE_INSTALL_BYTES} per file. */
const installFraction = ({ cachedBytes, cachedFiles = 0, totalBytes, totalFiles = 0 }: OfflineInstallCounts) => {
  const total = totalBytes + totalFiles * PER_FILE_INSTALL_BYTES;
  return total > 0 ? (cachedBytes + cachedFiles * PER_FILE_INSTALL_BYTES) / total : 0;
};

/**
 * Install fraction from which the file count paces the percentage. The last bytes
 * are often many small files, and byte progress alone sits at 99% while they
 * download.
 */
const FILE_PACED_TAIL_START = 0.9;

/**
 * Whole percent of an incomplete offline install, capped at 99; null when no total is known.
 * {@link installFraction} paces it until `fileTail` is set; from there the files cached since the tail began
 * pace the rest, and the percent never runs ahead of that fraction.
 * Entry counts alone are the fallback when no byte total is known.
 */
const offlineInstallPercent = (counts: OfflineInstallCounts) => {
  const { cachedFiles = 0, fileTail, totalBytes, totalFiles = 0 } = counts;
  const wholePercent = (fraction: number) => Math.min(99, Math.floor(fraction * 100));
  if (totalBytes <= 0) return totalFiles > 0 ? wholePercent(cachedFiles / totalFiles) : null;
  const weightFraction = installFraction(counts);
  const tailFiles = totalFiles - (fileTail?.cachedFiles ?? totalFiles);
  if (!fileTail || tailFiles <= 0) return wholePercent(weightFraction);
  const tailFileFraction = Math.max(0, cachedFiles - fileTail.cachedFiles) / tailFiles;
  return wholePercent(Math.min(weightFraction, fileTail.fraction + (1 - fileTail.fraction) * tailFileFraction));
};

type InstallCounts = { cachedBytes: number; cachedFiles: number; totalBytes: number; totalFiles: number };
type InstallStart = { cachedBytes: number; cachedFiles: number };

const isInstallStart = (value: unknown): value is InstallStart => {
  if (!value || typeof value !== "object") return false;
  const { cachedBytes, cachedFiles } = value as Record<string, unknown>;
  return Number.isFinite(cachedBytes) && Number.isFinite(cachedFiles);
};

const isInstallComplete = (state: InstallCounts) =>
  state.totalBytes > 0 && state.cachedBytes >= state.totalBytes && state.cachedFiles >= state.totalFiles;

/**
 * Prepares the progress states an install sends to pages for {@link offlineInstallPercent}.
 *
 * Counts are sent relative to the install's start: the bytes and files already cached
 * in the first state it records are taken off both the cached and total counts, so the
 * percent covers only this install's own work. An update keeps most files, and counting
 * them would open near 100% and sit there while the changed files download. Pages from
 * the previous build read these counts too, so the shift MUST stay in the counts rather
 * than in a field only new pages understand.
 *
 * The start is stored at `startUrl` in `cacheName`, so a worker the browser stopped and
 * restarted mid-install keeps it. `startUrl` MUST name the build, so one build never
 * counts from another's start. The start moves down when files are removed, and clears once
 * a state shows every byte and file cached. `clearOtherBuilds` removes the starts unfinished
 * installs of other builds left, and `reset` clears every build's start.
 *
 * `record` also adds the install's `fileTail`, and MUST see the states progress
 * reporters and pump replies send, in send order. The tail starts at the
 * {@link installFraction} of the first such state at or past {@link FILE_PACED_TAIL_START}, so the percentage
 * does not drop when it starts. It restarts when the file total changes or files are
 * evicted, and clears below the threshold.
 *
 * `attach` shifts the counts and adds the current tail without changing either, for
 * states read outside that order, such as snapshots, which could otherwise restart it.
 */
const createOfflineInstallProgressTracker = ({
  cacheName,
  log,
  startUrl,
}: {
  cacheName: string;
  log: (message: string, details?: Record<string, unknown>) => void;
  startUrl: string;
}) => {
  let start: InstallStart | null = null;
  let tail: (OfflineInstallTail & { totalFiles: number }) | null = null;
  let startLoad: Promise<void> | null = null;
  let startWrites: Promise<void> = Promise.resolve();
  const logStartError = (message: string) => (error: unknown) =>
    log(message, { error: error instanceof Error ? error.message : String(error) });
  const loadStart = () =>
    (startLoad ??= (async () => {
      const stored = await (await caches.open(cacheName)).match(startUrl);
      const parsed: unknown = stored ? await stored.json() : null;
      start ??= isInstallStart(parsed) ? parsed : null;
    })().catch(logStartError("offline install start read failed")));
  const startPath = new URL(startUrl).pathname;
  const deleteStarts = async (cache: Cache, isDeleted: (url: string) => boolean) => {
    const stored = (await cache.keys()).filter(
      (request) => new URL(request.url).pathname === startPath && isDeleted(request.url),
    );
    await Promise.all(stored.map((request) => cache.delete(request)));
  };
  const writeStart = (write: (cache: Cache) => Promise<unknown>) => {
    startWrites = startWrites
      .then(async () => write(await caches.open(cacheName)))
      .then(() => undefined)
      .catch(logStartError("offline install start write failed"));
  };
  const setStart = (next: InstallStart | null) => {
    start = next;
    if (!next) {
      writeStart((cache) => cache.delete(startUrl));
      return;
    }
    writeStart((cache) => cache.put(startUrl, Response.json(next)));
  };
  const fractionOf = (state: InstallCounts) => (state.totalBytes > 0 ? installFraction(state) : 0);
  const sinceStart = <T extends InstallCounts>(state: T): T => {
    if (!start) return state;
    return {
      ...state,
      cachedBytes: Math.max(0, state.cachedBytes - start.cachedBytes),
      cachedFiles: Math.max(0, state.cachedFiles - start.cachedFiles),
      totalBytes: Math.max(0, state.totalBytes - start.cachedBytes),
      totalFiles: Math.max(0, state.totalFiles - start.cachedFiles),
    };
  };
  const withTail = <T extends InstallCounts>(state: T): T & { fileTail?: OfflineInstallTail } => {
    const isCurrent = tail?.totalFiles === state.totalFiles && fractionOf(state) >= FILE_PACED_TAIL_START;
    if (!(tail && isCurrent)) return state;
    return { ...state, fileTail: { cachedFiles: tail.cachedFiles, fraction: tail.fraction } };
  };
  const attach = async <T extends InstallCounts>(state: T) => {
    await loadStart();
    return withTail(sinceStart(state));
  };
  const record = async <T extends InstallCounts>(state: T): Promise<T & { fileTail?: OfflineInstallTail }> => {
    await loadStart();
    if (isInstallComplete(state)) {
      if (start) setStart(null);
      tail = null;
      return state;
    }
    const isBelowStart = start && (state.cachedBytes < start.cachedBytes || state.cachedFiles < start.cachedFiles);
    if (!start || isBelowStart) {
      setStart({
        cachedBytes: Math.min(state.cachedBytes, start?.cachedBytes ?? state.cachedBytes),
        cachedFiles: Math.min(state.cachedFiles, start?.cachedFiles ?? state.cachedFiles),
      });
    }
    const shifted = sinceStart(state);
    const { cachedFiles, totalFiles } = shifted;
    const fraction = fractionOf(shifted);
    if (fraction < FILE_PACED_TAIL_START) {
      tail = null;
      return shifted;
    }
    if (!tail || tail.totalFiles !== totalFiles || cachedFiles < tail.cachedFiles) {
      tail = { cachedFiles, fraction, totalFiles };
    }
    return withTail(shifted);
  };
  /** Forgets the start and tail, for when the offline copy's files are removed. */
  const reset = () => {
    startLoad = Promise.resolve();
    tail = null;
    start = null;
    writeStart((cache) => deleteStarts(cache, () => true));
  };
  /**
   * Removes the starts other builds stored. Callers MUST run it only once no other build's
   * worker can still record, such as when this build's worker activates.
   */
  const clearOtherBuilds = () => {
    writeStart((cache) => deleteStarts(cache, (url) => url !== startUrl));
    return startWrites;
  };
  return { attach, clearOtherBuilds, record, reset };
};

export type { OfflineInstallTail };
export { createOfflineInstallProgressTracker, offlineInstallPercent };
