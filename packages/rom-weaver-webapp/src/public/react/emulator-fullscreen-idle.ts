import { useEffect, type RefObject } from "react";

/** How long the floating controls stay after the last movement. */
const IDLE_MS = 3000;

/**
 * In fullscreen, marks the player `data-idle` after a while without activity, which hides its floating controls.
 * The frame reports its own mouse movement as `player-activity` messages.
 */
const useFullscreenIdle = ({
  shellRef,
  frameRef,
  saveId,
  active,
}: {
  shellRef: RefObject<HTMLElement | null>;
  frameRef: RefObject<HTMLIFrameElement | null>;
  saveId: string;
  /** Fullscreen with nothing that holds the controls open: no menu, no pause, not stopped. */
  active: boolean;
}) => {
  useEffect(() => {
    const shell = shellRef.current;
    if (!(shell && active)) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
      // A pointer resting on the bar, or a keyboard user on it, is using it.
      if (shell.querySelector(".emulator-deck:hover, .emulator-deck :focus-visible")) wake();
      else shell.toggleAttribute("data-idle", true);
    };
    const wake = () => {
      shell.removeAttribute("data-idle");
      clearTimeout(timer);
      timer = setTimeout(hide, IDLE_MS);
    };
    const reported = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as { source?: string; kind?: string; gameId?: string; reveals?: boolean } | null;
      if (data?.source !== "rom-weaver-emulator" || data.kind !== "player-activity" || data.gameId !== saveId) return;
      // The visitor can ask that only a downward movement brings a hidden bar back.
      if (data.reveals || !shell.hasAttribute("data-idle")) wake();
    };
    wake();
    window.addEventListener("message", reported);
    shell.addEventListener("pointermove", wake);
    shell.addEventListener("pointerdown", wake);
    shell.addEventListener("focusin", wake);
    shell.addEventListener("keydown", wake);
    return () => {
      clearTimeout(timer);
      shell.removeAttribute("data-idle");
      window.removeEventListener("message", reported);
      shell.removeEventListener("pointermove", wake);
      shell.removeEventListener("pointerdown", wake);
      shell.removeEventListener("focusin", wake);
      shell.removeEventListener("keydown", wake);
    };
  }, [active, frameRef, saveId, shellRef]);
};

export { useFullscreenIdle };
