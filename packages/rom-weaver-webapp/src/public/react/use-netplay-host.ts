import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { areAlphaToolsEnabled } from "../../lib/alpha-tools.ts";
import { createLogger } from "../../lib/logging.ts";
import { createNetplayInviteUrl, createNetplayRoomId } from "../../lib/netplay-invite.ts";
import type { NetplayFrame } from "./components/emulator-netplay-script.ts";
import { hostNetplay, type NetplayStatus } from "./netplay-session.ts";
import { useUiLocalizer } from "./settings-context.tsx";

const logger = createLogger("netplay");

type NetplayHosting = { invite: string; launchKey: string; status: NetplayStatus };

type NetplayHostOptions = {
  core: string;
  wii: boolean;
  frameRef: RefObject<HTMLIFrameElement | null>;
  isMounted: boolean;
  /** Names the running player. A restarted or stopped game ends its room, because its picture ends. */
  launchKey: string;
  showToast: (text: string) => void;
};

const findNetplayFrame = (frame: HTMLIFrameElement | null): NetplayFrame | undefined =>
  (frame?.contentWindow as (Window & { __romWeaverNetplay?: NetplayFrame }) | null | undefined)?.__romWeaverNetplay;

/** The room that this browser's game is shared in, if any. */
const useNetplayHost = ({ core, frameRef, isMounted, launchKey, showToast, wii }: NetplayHostOptions) => {
  const localizer = useUiLocalizer();
  const [hosting, setHosting] = useState<NetplayHosting>();
  const endRef = useRef<() => void>(undefined);

  const end = useCallback(() => {
    endRef.current?.();
    endRef.current = undefined;
    setHosting(undefined);
  }, []);

  const start = useCallback(() => {
    end();
    const frame = findNetplayFrame(frameRef.current);
    const stream = frame?.start();
    if (!(frame && stream)) {
      showToast(localizer.message("ui.netplay.failed"));
      return;
    }
    // The player can be gone when its room ends.
    const inFrame = (call: () => void) => {
      try {
        call();
      } catch (error) {
        logger.trace("The netplay player is gone", { message: String(error) });
      }
    };
    const roomId = createNetplayRoomId();
    const session = hostNetplay({
      game: { core, wii },
      onInput: (input, value) => inFrame(() => frame.input(input, value)),
      onStatus: (status) => {
        setHosting((current) => current && { ...current, status });
        if (status === "connected") showToast(localizer.message("ui.netplay.joined"));
        if (status === "lost") showToast(localizer.message("ui.netplay.left"));
      },
      roomId,
      stream,
    });
    endRef.current = () => {
      session.end();
      inFrame(frame.stop);
    };
    setHosting({ invite: createNetplayInviteUrl(roomId, window.location.href), launchKey, status: "waiting" });
  }, [core, end, frameRef, launchKey, localizer, showToast, wii]);

  const isGameGone = hosting !== undefined && !(isMounted && hosting.launchKey === launchKey);
  useEffect(() => {
    if (isGameGone) end();
  }, [end, isGameGone]);
  useEffect(() => end, [end]);

  return {
    end,
    hosting,
    /** The row of the player's menu. Only the alpha tools have it. */
    menu: areAlphaToolsEnabled() ? { isHosting: hosting !== undefined, toggle: hosting ? end : start } : undefined,
    start,
  };
};

export type { NetplayHosting };
export { useNetplayHost };
