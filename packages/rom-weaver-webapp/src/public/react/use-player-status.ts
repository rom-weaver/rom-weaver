import { type RefObject, useEffect, useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import { type PlayerMessage, readPlayerMessage } from "./emulator-player-message.ts";

const logger = createLogger("emulator-player-status");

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

const isPlayerOver = (status: PlayerStatus | undefined) => status?.phase === "failed" || status?.phase === "crashed";

/** What the current player says about its start and its end. A new game URL means a new player. */
const usePlayerStatus = ({
  frameRef,
  gameUrl,
  saveId,
}: {
  frameRef: RefObject<HTMLIFrameElement | null>;
  gameUrl: string | null;
  saveId: string | undefined;
}): PlayerStatus | undefined => {
  const [status, setStatus] = useState<PlayerStatus>();
  useEffect(() => {
    if (!(gameUrl && saveId)) return undefined;
    let over = false;
    const receive = (event: MessageEvent<unknown>) => {
      const data = readPlayerMessage(event, frameRef.current, saveId);
      const next = data && readStatus(data);
      // The first end is the cause. What a dead player says after it is not.
      if (!next || over) return;
      over = isPlayerOver(next);
      if (over) logger.warn("the player ended", next);
      setStatus(next);
    };
    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
      setStatus(undefined);
    };
  }, [frameRef, gameUrl, saveId]);
  return gameUrl ? status : undefined;
};

export type { PlayerStatus };
export { isPlayerOver, usePlayerStatus };
