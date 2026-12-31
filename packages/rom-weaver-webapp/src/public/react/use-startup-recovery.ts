import { type RefObject, useEffect, useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import { repairEmulatorJsCache } from "../../webapp/pwa/offline-warmup-client.ts";
import { useLatestRef } from "./use-latest-ref.ts";

const logger = createLogger("emulator-startup");

/** 0 is the normal start, 1 follows a cache repair, and 2 also leaves out the user's settings. */
type StartupAttempt = 0 | 1 | 2;

const NOTICES = {
  defaults: "The game did not start. Trying default settings. Your settings are kept.",
  failed: "The game did not start. The app log has the details.",
  repair: "The game did not start. Downloading the emulator again.",
  startedWithDefaults: "Started with default settings. One of your emulator settings stops this game.",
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
) => {
  const storage = await navigator.storage?.estimate?.().catch(() => undefined);
  logger.warn("the game did not start", { ...failure, storage });
  if (attempt === 2) return showToast(NOTICES.failed);
  if (attempt === 1) return showToast(NOTICES.defaults);
  showToast(NOTICES.repair);
  const report = await repairEmulatorJsCache().catch((error: unknown) => ({ error: String(error) }));
  logger.warn("checked the offline emulator files", { report });
};

/** Retries a player that does not start: first with fresh emulator files, then with default settings. */
const useStartupRecovery = ({ iframeRef, playerKey, details, showToast }: StartupRecoveryInput): StartupAttempt => {
  const [recovery, setRecovery] = useState<{ playerKey: string; attempt: StartupAttempt }>({ attempt: 0, playerKey });
  const attempt = recovery.playerKey === playerKey ? recovery.attempt : 0;
  const latest = useLatestRef({ details, showToast });
  useEffect(() => {
    let current = true;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as { source?: string; kind?: string; reason?: string; loadingText?: string } | null;
      if (data?.source !== "rom-weaver-emulator") return;
      if (data.kind === "game-started" && attempt === 2) latest.current.showToast(NOTICES.startedWithDefaults);
      if (data.kind !== "startup-failed") return;
      const failure = { ...latest.current.details, attempt, loadingText: data.loadingText, reason: data.reason };
      void recover(failure, attempt, latest.current.showToast).then(() => {
        if (current && attempt < 2) setRecovery({ attempt: attempt === 0 ? 1 : 2, playerKey });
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
