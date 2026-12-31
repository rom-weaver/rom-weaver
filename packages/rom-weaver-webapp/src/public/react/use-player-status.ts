import { type RefObject, useEffect, useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import { type PlayerMessage, readPlayerMessage } from "./emulator-player-message.ts";
import { useLatestRef } from "./use-latest-ref.ts";
import { canRetryStart, isLastStart } from "./use-startup-recovery.ts";

const logger = createLogger("emulator");

type FailReason =
  /** The core refused the game. */
  | "game"
  /** The core refused the game, and `detail` holds its own reason. */
  | "core"
  /** A file of the emulator did not arrive. */
  | "download"
  /** EmulatorJS itself did not load. */
  | "loader"
  | "start";

/** Where the player stands. There is none until its frame says something. */
type PlayerStatus =
  | { phase: "loading"; step: "download" | "start" | "unpack"; percent?: number }
  /** The browser wants a tap before the game can play sound. */
  | { phase: "waiting" }
  | { phase: "running" }
  | { phase: "failed"; reason: FailReason; detail?: string }
  | { phase: "crashed" };

const readFailReason = (reason: unknown): FailReason => (reason === "game" || reason === "download" ? reason : "start");

const readStatus = ({ kind, message, percent, reason, step }: PlayerMessage): PlayerStatus | undefined => {
  switch (kind) {
    case "player-progress":
      return {
        percent: typeof percent === "number" ? percent : undefined,
        phase: "loading",
        step: step === "download" || step === "unpack" ? step : "start",
      };
    case "player-waiting":
      return { phase: "waiting" };
    case "player-running":
      return { phase: "running" };
    case "player-crashed":
      return { phase: "crashed" };
    case "player-failed":
      return { phase: "failed", reason: readFailReason(reason) };
    case "startup-failed":
      return { phase: "failed", reason: "start" };
    case "player-load-failed":
      return { phase: "failed", reason: "loader" };
    // Azahar's own reason for a game it could not load, which it otherwise only logs behind a black screen.
    case "core-error":
      return {
        detail: typeof message === "string" && message.trim() ? message : "The emulator gave no reason.",
        phase: "failed",
        reason: "core",
      };
    default:
      return undefined;
  }
};

const END_LOG_LINES: Readonly<Record<FailReason, string>> = {
  core: "The emulator could not start this game.",
  download: "the player could not download the emulator",
  game: "the emulator refused the game",
  loader: "the player could not load its files",
  start: "the player failed while it was starting",
};

const endLogLine = (status: PlayerStatus) => {
  if (status.phase === "crashed") return "the game stopped working";
  return status.phase === "failed" ? END_LOG_LINES[status.reason] : undefined;
};

const isPlayerOver = (status: PlayerStatus | undefined) => status?.phase === "failed" || status?.phase === "crashed";

/** A failed start that the next try replaces. */
const RETRYING: PlayerStatus = { phase: "loading", step: "start" };

/**
 * What the current player says about its start and its end. A new game URL means a new player. A start that is tried
 * again still counts as loading, and `useStartupRecovery` logs it.
 */
const usePlayerStatus = ({
  core,
  frameRef,
  gameUrl,
  saveId,
}: {
  /** Named in the app log. */
  core: string | null | undefined;
  frameRef: RefObject<HTMLIFrameElement | null>;
  gameUrl: string | null;
  saveId: string | undefined;
}): PlayerStatus | undefined => {
  const [status, setStatus] = useState<PlayerStatus>();
  const coreRef = useLatestRef(core);
  useEffect(() => {
    if (!(gameUrl && saveId)) return undefined;
    let over = false;
    // A start that only took too long can still end well.
    let stalled = false;
    // A player can repeat itself. Each kind of end is logged once.
    const logged = new Set<string>();
    const logEnd = (next: PlayerStatus) => {
      const line = endLogLine(next);
      if (!line || logged.has(line)) return;
      logged.add(line);
      logger.error(line, { core: coreRef.current, detail: next.phase === "failed" ? next.detail : undefined });
    };
    const receive = (event: MessageEvent<unknown>) => {
      const data = readPlayerMessage(event, frameRef.current, saveId);
      const next = data && readStatus(data);
      if (!next) return;
      const isRetried = canRetryStart(data) && !isLastStart(frameRef.current);
      if (!isRetried) logEnd(next);
      // The first end is the cause. What a dead player says after it is not.
      if (over && !(stalled && next.phase === "running")) return;
      if (isRetried) {
        setStatus(RETRYING);
        return;
      }
      over = isPlayerOver(next);
      stalled = data.reason === "stalled";
      setStatus(next);
    };
    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
      setStatus(undefined);
    };
  }, [coreRef, frameRef, gameUrl, saveId]);
  return gameUrl ? status : undefined;
};

export type { PlayerStatus };
export { isPlayerOver, usePlayerStatus };
