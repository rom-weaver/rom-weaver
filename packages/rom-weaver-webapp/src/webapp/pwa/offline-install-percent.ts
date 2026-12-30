/** Install fraction and cached file count when an install entered its file-paced tail. */
type OfflineInstallTail = { cachedFiles: number; fraction: number };

type OfflineInstallCounts = {
  cachedBytes: number;
  cachedFiles?: number;
  fileTail?: OfflineInstallTail;
  /** Files' worth of downloads not yet in `cachedFiles`, such as 0.5 for a half-downloaded file. */
  partialFiles?: number;
  totalBytes: number;
  totalFiles?: number;
};

/** Bytes added to each file's download size for its request and cache write. */
const PER_FILE_INSTALL_BYTES = 16 * 1024;

/** Share of the install's weight cached: download bytes plus {@link PER_FILE_INSTALL_BYTES} per file. */
const installFraction = ({ cachedBytes, cachedFiles = 0, totalBytes, totalFiles = 0 }: OfflineInstallCounts) => {
  const total = totalBytes + totalFiles * PER_FILE_INSTALL_BYTES;
  return total > 0 ? (cachedBytes + cachedFiles * PER_FILE_INSTALL_BYTES) / total : 0;
};

/**
 * Install fraction from which the file count paces the percentage.
 * Byte progress alone sits at 99% while many small files finish.
 */
const FILE_PACED_TAIL_START = 0.9;

/**
 * Whole percent of an incomplete install, capped at 99; null when no total is known.
 * Paced by `installFraction` until `fileTail` is set.
 * Then paced by files cached since the tail began, never ahead of `installFraction`.
 * `partialFiles` counts too, so one large download still moves it.
 * Entry counts are the fallback without a byte total.
 */
const offlineInstallPercent = (counts: OfflineInstallCounts) => {
  const { cachedFiles = 0, fileTail, partialFiles = 0, totalBytes, totalFiles = 0 } = counts;
  const wholePercent = (fraction: number) => Math.min(99, Math.floor(fraction * 100));
  if (totalBytes <= 0) return totalFiles > 0 ? wholePercent(cachedFiles / totalFiles) : null;
  const weightFraction = installFraction(counts);
  const tailFiles = totalFiles - (fileTail?.cachedFiles ?? totalFiles);
  if (!fileTail || tailFiles <= 0) return wholePercent(weightFraction);
  const tailFileFraction = Math.max(0, cachedFiles + partialFiles - fileTail.cachedFiles) / tailFiles;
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
 * Counts are relative to the install's start.
 * The shift MUST stay in the counts, because the previous build's pages read them.
 * The start is stored at `startUrl` in `cacheName`, and `startUrl` MUST name the build.
 * `record` MUST see states in send order, and adds the install's `fileTail`.
 * `attach` shifts counts and adds the current tail without changing either.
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
  /** Sets the start to `state` when there is none yet. Lowers it when `state` is below it. */
  const lowerStartTo = (state: InstallCounts) => {
    const isBelowStart = start && (state.cachedBytes < start.cachedBytes || state.cachedFiles < start.cachedFiles);
    if (start && !isBelowStart) return;
    setStart({
      cachedBytes: Math.min(state.cachedBytes, start?.cachedBytes ?? state.cachedBytes),
      cachedFiles: Math.min(state.cachedFiles, start?.cachedFiles ?? state.cachedFiles),
    });
  };
  const record = async <T extends InstallCounts>(state: T): Promise<T & { fileTail?: OfflineInstallTail }> => {
    await loadStart();
    if (isInstallComplete(state)) {
      if (start) setStart(null);
      tail = null;
      return state;
    }
    lowerStartTo(state);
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
  /** Forgets the start and tail, and deletes every build's stored start. */
  const reset = () => {
    startLoad = Promise.resolve();
    tail = null;
    start = null;
    writeStart((cache) => deleteStarts(cache, () => true));
  };
  /**
   * Removes the starts other builds stored.
   * Callers MUST run it only after no other build's worker can still record.
   */
  const clearOtherBuilds = () => {
    writeStart((cache) => deleteStarts(cache, (url) => url !== startUrl));
    return startWrites;
  };
  return { attach, clearOtherBuilds, record, reset };
};

export type { OfflineInstallTail };
export { createOfflineInstallProgressTracker, offlineInstallPercent };
