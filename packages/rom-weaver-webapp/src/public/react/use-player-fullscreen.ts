import { useCallback, useEffect, useRef, useState } from "react";
import type { EmulatorSessionEntry } from "./emulator-session-store.ts";

/** The player shell's fullscreen: the browser's own, or the page's stand-in for it. */
const usePlayerFullscreen = (currentGame: EmulatorSessionEntry | null) => {
  const playerShellRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false);
  useEffect(() => {
    if (typeof document === "undefined" || !pseudoFullscreen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [pseudoFullscreen]);

  // Leaving the game must not strand the page in the pseudo-fullscreen state.
  useEffect(() => {
    if (!currentGame) setPseudoFullscreen(false);
  }, [currentGame]);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    // A player that was removed leaves no element on either side, which is not fullscreen.
    const handleFullscreenChange = () =>
      setFullscreen(Boolean(document.fullscreenElement) && document.fullscreenElement === playerShellRef.current);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (typeof document === "undefined") return;
    const frame = playerShellRef.current;
    // iOS WebKit exposes the Fullscreen API on <video> only, so requesting it on
    // the player throws and the button does nothing. Fall back to filling the
    // viewport ourselves there.
    if (!frame || typeof frame.requestFullscreen !== "function") {
      setPseudoFullscreen((active) => !active);
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    void frame.requestFullscreen().catch(() => undefined);
  }, []);

  return {
    fullscreen: fullscreen || pseudoFullscreen,
    playerShellRef,
    pseudoFullscreen,
    setPseudoFullscreen,
    toggleFullscreen,
  };
};

/** Opens and closes the dialog that shows the player in pseudo-fullscreen. */
const useFullscreenDialog = ({
  invalidFds,
  pseudoFullscreen,
  setPseudoFullscreen,
  showStage,
}: {
  invalidFds: boolean;
  pseudoFullscreen: boolean;
  setPseudoFullscreen: (pseudoFullscreen: boolean) => void;
  showStage: boolean;
}) => {
  const fullscreenDialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!showStage) {
      if (invalidFds) setPseudoFullscreen(false);
      return undefined;
    }
    const dialog = fullscreenDialogRef.current;
    if (!dialog || typeof dialog.showModal !== "function") return undefined;
    // The top layer is what escapes the panel's `overflow: clip`; a plain fixed
    // player is clipped away by it. The dialog wraps the player at all times so
    // opening it never reparents the iframe, which would reload the game.
    if (pseudoFullscreen && !dialog.open) dialog.showModal();
    if (!pseudoFullscreen && dialog.open) dialog.close();
    const handleClose = () => setPseudoFullscreen(false);
    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, [showStage, invalidFds, pseudoFullscreen, setPseudoFullscreen]);
  return fullscreenDialogRef;
};

export { useFullscreenDialog, usePlayerFullscreen };
