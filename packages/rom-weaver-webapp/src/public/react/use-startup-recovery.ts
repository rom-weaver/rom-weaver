import { type RefObject, useEffect, useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import { repairEmulatorJsCache } from "../../webapp/pwa/offline-warmup-client.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { useLatestRef } from "./use-latest-ref.ts";

const logger = createLogger("emulator-startup");

/** 0 is the normal start, 1 follows a cache repair, and 2 also leaves out the user's settings. */
type StartupAttempt = 0 | 1 | 2;

/** The frame's messages for a load that stopped and for files that never ran. */
const FAILURE_KINDS = new Set(["player-load-failed", "startup-failed"]);

const readFrameMessage = (event: MessageEvent, frame: HTMLIFrameElement | null) => {
  if (event.source !== frame?.contentWindow) return null;
  const data = event.data as { source?: string; kind?: string; reason?: string; loadingText?: string } | null;
  return data?.source === "rom-weaver-emulator" ? data : null;
};

type StartupRecoveryInput = {
  iframeRef: RefObject<HTMLIFrameElement | null>;
  playerKey: string;
  /** Logged with each failure, to show what the player ran with. */
  details: Record<string, unknown>;
  showToast: (text: string) => void;
};

/** Logs a failed start and prepares the next try. */
const recover = async (
  failure: Record<string, unknown>,
  attempt: StartupAttempt,
  showToast: (text: string) => void,
  localizer: ReturnType<typeof useUiLocalizer>,
) => {
  const storage = await navigator.storage?.estimate?.().catch(() => undefined);
  logger.warn("the game did not start", { ...failure, storage });
  if (attempt === 2) return showToast(localizer.message("ui.player.startFailed"));
  if (attempt === 1) return showToast(localizer.message("ui.player.startRetryDefaults"));
  showToast(localizer.message("ui.player.startRetryDownload"));
  const report = await repairEmulatorJsCache().catch((error: unknown) => ({ error: String(error) }));
  logger.warn("checked the offline emulator files", { report });
};

/** Retries a player that does not start: first with fresh emulator files, then with default settings. */
const useStartupRecovery = ({ iframeRef, playerKey, details, showToast }: StartupRecoveryInput): StartupAttempt => {
  const [recovery, setRecovery] = useState<{ playerKey: string; attempt: StartupAttempt }>({ attempt: 0, playerKey });
  const attempt = recovery.playerKey === playerKey ? recovery.attempt : 0;
  const localizer = useUiLocalizer();
  const latest = useLatestRef({ details, localizer, showToast });
  useEffect(() => {
    let current = true;
    let started = false;
    const onMessage = (event: MessageEvent) => {
      const data = readFrameMessage(event, iframeRef.current);
      if (!data) return;
      if (data.kind === "game-started") started = true;
      if (data.kind === "game-started" && attempt === 2)
        latest.current.showToast(latest.current.localizer.message("ui.player.startedWithDefaults"));
      if (!FAILURE_KINDS.has(data.kind ?? "")) return;
      const failure = { ...latest.current.details, attempt, loadingText: data.loadingText, reason: data.reason };
      void recover(failure, attempt, latest.current.showToast, latest.current.localizer).then(() => {
        // A slow load can still start while the emulator files are checked.
        if (current && !started && attempt < 2) setRecovery({ attempt: attempt === 0 ? 1 : 2, playerKey });
      });
    };
    window.addEventListener("message", onMessage);
    return () => {
      current = false;
      window.removeEventListener("message", onMessage);
    };
  }, [attempt, iframeRef, latest, playerKey]);
  return attempt;
};

export { useStartupRecovery };
