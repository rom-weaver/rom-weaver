import { type RefObject, useEffect, useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import { repairEmulatorJsCache } from "../../webapp/pwa/offline-warmup-client.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { type PlayerMessage, readPlayerMessage } from "./emulator-player-message.ts";
import { useLatestRef } from "./use-latest-ref.ts";

const logger = createLogger("emulator-startup");

/**
 * 0 is the normal start. 1 follows a cache check.
 * 2 uses default settings, except sound.
 */
type StartupAttempt = 0 | 1 | 2;

/** The frame's messages for a load that stopped, for files that never ran and for a start that ended in an error. */
const FAILURE_KINDS = new Set(["player-failed", "player-load-failed", "startup-failed"]);

/** Whether another try can help. It cannot when the core refused the game. */
const canRetryStart = ({ kind, refused }: PlayerMessage) => FAILURE_KINDS.has(String(kind)) && refused !== true;

/** The frame's messages for a player that ended for good, unless `canRetryStart` says otherwise. */
const END_KINDS = new Set(["core-error", "player-crashed", "player-failed"]);

/** What one try has said so far. */
type TryState = { ended: boolean; failed: boolean; started: boolean };

/** Notes what the frame says. True for its first failure: more than one script in the frame can report the same one. */
const isNewFailure = (state: TryState, data: PlayerMessage) => {
  if (data.kind === "game-started") state.started = true;
  if (!canRetryStart(data)) {
    if (END_KINDS.has(String(data.kind))) state.ended = true;
    return false;
  }
  if (state.failed || state.ended) return false;
  state.failed = true;
  return true;
};

/** Whether the player in `frame` is the last one that starts by itself. */
const isLastStart = (frame: HTMLIFrameElement | null) => frame?.dataset.startAttempt === "2";

type StartupRecoveryInput = {
  iframeRef: RefObject<HTMLIFrameElement | null>;
  playerKey: string;
  saveId: string;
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

/** Retries a player that does not start: a cache check first, then default settings. */
const useStartupRecovery = ({
  iframeRef,
  playerKey,
  saveId,
  details,
  showToast,
}: StartupRecoveryInput): StartupAttempt => {
  const [recovery, setRecovery] = useState<{ playerKey: string; attempt: StartupAttempt }>({ attempt: 0, playerKey });
  const attempt = recovery.playerKey === playerKey ? recovery.attempt : 0;
  const localizer = useUiLocalizer();
  const latest = useLatestRef({ details, localizer, showToast });
  useEffect(() => {
    let current = true;
    const state: TryState = { ended: false, failed: false, started: false };
    const onMessage = (event: MessageEvent) => {
      const data = readPlayerMessage(event, iframeRef.current, saveId);
      if (!data) return;
      if (data.kind === "game-started" && attempt === 2)
        latest.current.showToast(latest.current.localizer.message("ui.player.startedWithDefaults"));
      if (!isNewFailure(state, data)) return;
      const failure = { ...latest.current.details, attempt, loadingText: data.loadingText, reason: data.reason };
      void recover(failure, attempt, latest.current.showToast, latest.current.localizer).then(() => {
        // A slow load can still start while the emulator files are checked.
        if (!current || state.started || state.ended || attempt === 2) return;
        setRecovery({ attempt: attempt === 0 ? 1 : 2, playerKey });
      });
    };
    window.addEventListener("message", onMessage);
    return () => {
      current = false;
      window.removeEventListener("message", onMessage);
    };
  }, [attempt, iframeRef, latest, playerKey, saveId]);
  return attempt;
};

export { canRetryStart, isLastStart, useStartupRecovery };
