import { useEffect } from "react";

/* Browser toolbars take less than this from the visual viewport; keyboards take more. */
const KEYBOARD_MIN_HEIGHT = 120;
/** Time the on-screen keyboard takes to rise. */
const KEYBOARD_RETURN_MS = 300;

/* The on-screen keyboard covers the dock without resizing the layout
   viewport on iOS, so the sheet and the Find dialog read the visual viewport and sit on top of
   the keyboard instead of behind it. iOS also pans the page, so
   the inset can be smaller than the dock. */
const useKeyboardInset = (keyboardCanCover: boolean) => {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!(keyboardCanCover && viewport)) return undefined;
    const root = document.documentElement;
    const clear = () => {
      root.style.removeProperty("--keyboard-inset");
      root.style.removeProperty("--keyboard-view-height");
    };
    const update = () => {
      const layoutHeight = Math.max(window.innerHeight, root.clientHeight);
      // Scale cancels pinch zoom, which shrinks the visual viewport as well.
      if (layoutHeight - viewport.height * viewport.scale < KEYBOARD_MIN_HEIGHT) {
        clear();
        return;
      }
      const covered = Math.max(0, layoutHeight - viewport.height - viewport.offsetTop);
      root.style.setProperty("--keyboard-inset", `${Math.round(covered)}px`);
      root.style.setProperty("--keyboard-view-height", `${Math.round(viewport.height)}px`);
    };
    // iOS can bring the keyboard back after an app switch without a viewport event, so a
    // return reads it again once the keyboard has had time to rise.
    let timer: number | undefined;
    const updateLater = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(update, KEYBOARD_RETURN_MS);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    document.addEventListener("visibilitychange", updateLater);
    document.addEventListener("focusin", updateLater);
    window.addEventListener("pageshow", updateLater);
    return () => {
      window.clearTimeout(timer);
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      document.removeEventListener("visibilitychange", updateLater);
      document.removeEventListener("focusin", updateLater);
      window.removeEventListener("pageshow", updateLater);
      clear();
    };
  }, [keyboardCanCover]);
};

export { useKeyboardInset };
