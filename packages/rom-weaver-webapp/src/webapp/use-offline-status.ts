import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { OfflineWarmupDisplayProgress, RuntimeState } from "./components/shell.tsx";
import { isReactWebappDevelopmentMode } from "./development-defaults.ts";
import { logLaunchPaintTiming } from "./pwa/launch-paint-timing.ts";
import {
  createOfflineWarmupProgressGate,
  getInitialOfflineCopyState,
  getOfflineCopyState,
  listenForOfflinePrecacheProgress,
  listenForServiceWorkerLog,
  persistOfflineReady,
  queryOfflineReadyState,
  readInitialOfflineReady,
  scheduleOfflineWarmup,
  subscribeOfflineCopyState,
} from "./pwa/offline-warmup-client.ts";
import { offlineInstallPercent } from "./pwa/offline-install-percent.ts";
import { useCountingPercent } from "./use-counting-percent.ts";

/** Offline warm-up progress plus the development-only runtime-state preview. */
const useOfflineStatus = () => {
  // Offline readiness requires the app, EmulatorJS, and required or selected identify groups to be cached.
  // Unknown or incomplete progress keeps the status at installing.
  const [offlineProgress, setOfflineProgress] = useState<OfflineWarmupDisplayProgress | null>(() =>
    readInitialOfflineReady() ? { cachedBytes: 0, ready: true, totalBytes: 0 } : null,
  );
  const [previewUpdateDismissed, setPreviewUpdateDismissed] = useState(false);
  const [previewRuntimeState, setPreviewRuntimeState] = useState<RuntimeState | null>(null);
  const changePreviewRuntimeState = useCallback((state: RuntimeState | null) => {
    if (!isReactWebappDevelopmentMode()) return;
    setPreviewRuntimeState(state);
    setPreviewUpdateDismissed(false);
  }, []);
  const { enabled } = useSyncExternalStore(subscribeOfflineCopyState, getOfflineCopyState, getInitialOfflineCopyState);
  const isInstalling = enabled && offlineProgress !== null && !offlineProgress.ready;
  // The totals name the install: they change when the person picks other databases.
  const displayPercent = useCountingPercent(
    isInstalling ? offlineInstallPercent(offlineProgress) : null,
    `${offlineProgress?.totalBytes}:${offlineProgress?.totalFiles}`,
  );
  const shownProgress = useMemo(
    () => offlineProgress && { ...offlineProgress, displayPercent },
    [offlineProgress, displayPercent],
  );
  const previewOfflineProgress =
    previewRuntimeState === "installing" ? { cachedBytes: 40, ready: false, totalBytes: 100 } : shownProgress;
  const onWarmupProgress = useCallback((progress: OfflineWarmupDisplayProgress) => {
    const next = { ...progress, ready: getOfflineCopyState().enabled && progress.ready };
    setOfflineProgress(next);
    persistOfflineReady(next.ready);
  }, []);
  useEffect(() => {
    const progressGate = createOfflineWarmupProgressGate(onWarmupProgress);
    // A page that loads after the warm-up finished gets no progress events;
    // ask the worker once so the chip does not stay "installing" forever.
    void queryOfflineReadyState().then((state) => {
      if (state) progressGate.acceptSnapshot(state);
    });
    // First visit: the installing worker broadcasts precache progress before
    // it controls the page, long before the warm-up can pump.
    const stopPrecacheProgress = listenForOfflinePrecacheProgress(progressGate.acceptPrecache);
    // The worker logs to a console the exported page log never sees, so relay
    // its lines here for the whole life of the page.
    const stopWorkerLog = listenForServiceWorkerLog();
    logLaunchPaintTiming();
    const cancelWarmup = scheduleOfflineWarmup({ onProgress: progressGate.acceptLive });
    return () => {
      stopPrecacheProgress();
      stopWorkerLog();
      cancelWarmup();
    };
  }, [onWarmupProgress]);
  return {
    changePreviewRuntimeState,
    previewOfflineProgress,
    previewRuntimeState,
    previewUpdateDismissed,
    setPreviewUpdateDismissed,
  };
};

export { useOfflineStatus };
