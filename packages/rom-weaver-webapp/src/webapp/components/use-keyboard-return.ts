import { type RefObject, useEffect } from "react";

/** A finger that moves farther than this is scrolling, not tapping. */
const TAP_SLOP_PX = 10;

/**
 * Keeps the box above the on-screen keyboard after an app switch. The box keeps focus on the way
 * out. iOS moves the page up only for a focus made by a tap, so the next tap on a part that is not
 * a control drops focus and takes it again.
 */
const useKeyboardReturn = (inputRef: RefObject<HTMLInputElement | null>, open: boolean) => {
  useEffect(() => {
    if (!open) return undefined;
    let needsTap = false;
    let tapStart: { x: number; y: number } | null = null;
    const leave = () => {
      if (inputRef.current && document.activeElement === inputRef.current) needsTap = true;
    };
    const onVisibility = () => {
      if (document.hidden) leave();
      else if (needsTap) inputRef.current?.focus({ preventScroll: true });
    };
    const onTouchStart = (event: TouchEvent) => {
      const finger = event.touches[0];
      tapStart = event.touches.length === 1 && finger ? { x: finger.clientX, y: finger.clientY } : null;
    };
    const onTouchMove = (event: TouchEvent) => {
      const finger = event.touches[0];
      if (!(tapStart && finger)) return;
      if (Math.hypot(finger.clientX - tapStart.x, finger.clientY - tapStart.y) > TAP_SLOP_PX) tapStart = null;
    };
    const onTouchEnd = (event: TouchEvent) => {
      const input = inputRef.current;
      if (!(needsTap && tapStart && input)) return;
      // A control does its own job.
      if (event.target instanceof Element && event.target.closest("a, button")) return;
      needsTap = false;
      event.preventDefault();
      input.blur();
      input.focus({ preventScroll: true });
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", leave);
    window.addEventListener("pagehide", leave);
    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove", onTouchMove, { passive: true });
    document.addEventListener("touchend", onTouchEnd);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", leave);
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("touchend", onTouchEnd);
    };
  }, [inputRef, open]);
};

export { useKeyboardReturn };
