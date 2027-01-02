import { type RefObject, useEffect } from "react";
import { logStep } from "../../lib/logging.ts";
import { readPlayerMessage } from "./emulator-player-message.ts";
import type { EmulatorSessionEntry } from "./emulator-session-store.ts";

/** Logs when a game opens (with its core and size), starts (with its core), and closes. Its name is never logged. */
const useEmulatorSteps = ({
  core,
  game,
  iframeRef,
  saveId,
}: {
  core: string | null | undefined;
  game: EmulatorSessionEntry | null;
  iframeRef: RefObject<HTMLIFrameElement | null>;
  saveId: string | undefined;
}) => {
  const id = game?.id;
  const size = game?.sizeBytes || game?.blob?.size;
  const source = game?.source;
  useEffect(() => {
    if (!id) return undefined;
    logStep("emulator", "opened a game", { core, size, source });
    return () => logStep("emulator", "closed the game");
  }, [core, id, size, source]);
  useEffect(() => {
    if (!saveId) return undefined;
    const started = (event: MessageEvent<unknown>) => {
      if (readPlayerMessage(event, iframeRef.current, saveId)?.kind === "game-started") {
        logStep("emulator", "started the game", { core });
      }
    };
    window.addEventListener("message", started);
    return () => window.removeEventListener("message", started);
  }, [core, iframeRef, saveId]);
};

export { useEmulatorSteps };
