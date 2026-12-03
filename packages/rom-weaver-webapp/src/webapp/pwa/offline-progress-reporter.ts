import type { OfflineReadyState } from "../offline-warmup.ts";
import { offlineInstallPercent } from "./offline-install-percent.ts";

const createOfflineProgressReporter = <T extends OfflineReadyState>(
  read: () => Promise<T>,
  report: (progress: T) => void | Promise<void>,
  onError: (error: unknown) => void,
) => {
  let pending = false;
  let forceNext = false;
  let running: Promise<void> | null = null;
  let previousPercent: number | null | undefined;
  // Chunk notifications MUST share one pending read so cache work cannot build a backlog.
  const update = (force = false): Promise<void> => {
    pending = true;
    forceNext ||= force;
    if (running) return running;
    running = (async () => {
      while (pending) {
        pending = false;
        const forced = forceNext;
        forceNext = false;
        const progress = await read();
        const percent = offlineInstallPercent(progress);
        if (!forced && percent === previousPercent) continue;
        previousPercent = percent;
        await report(progress);
      }
    })()
      .catch(onError)
      .finally(() => {
        running = null;
        if (pending) return update();
        return undefined;
      });
    return running;
  };
  return { update, flush: () => running ?? Promise.resolve() };
};

/**
 * Runs `refresh` after each `request`. Requests made while a run waits fold into it, so at
 * most one run waits behind the running one; the last run starts after the last request.
 */
const createCoalescedRefresh = (refresh: () => Promise<void>, onError: (error: unknown) => void) => {
  let isQueued = false;
  let runs = Promise.resolve();
  const request = () => {
    if (isQueued) return;
    isQueued = true;
    runs = runs
      .then(() => {
        isQueued = false;
        return refresh();
      })
      .catch(onError);
  };
  return { request, settled: () => runs };
};

export { createCoalescedRefresh, createOfflineProgressReporter };
