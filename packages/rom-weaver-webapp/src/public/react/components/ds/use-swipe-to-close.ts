import { type RefObject, useEffect } from "react";
import { createLogger } from "../../../../lib/logging.ts";

const logger = createLogger("swipe-to-close");

/** The widths at which a console dialog is a full-screen page (dialogs.css). */
const PHONE_QUERY = "(max-width: 720px), (max-width: 860px) and (max-height: 520px)";
const SWIPE_HOLD_MS = 80;

type SwipeDrag = {
  id: number;
  lastTime: number;
  lastX: number;
  on: boolean;
  velocity: number;
  x: number;
  y: number;
};

/**
 * Phone only: drag the page's left edge to the right to close, the way a pushed page goes back. The frame follows the finger, and a
 * release past a quarter of the width, or a light flick, finishes the close so
 * a deliberate swipe does not spring back.
 */
const useSwipeToClose = (frameRef: RefObject<HTMLDivElement | null>, onClose: () => void, open: boolean) => {
  useEffect(() => {
    const frame = frameRef.current;
    if (!(open && frame)) return undefined;
    const phone = window.matchMedia(PHONE_QUERY);
    let drag: SwipeDrag | null = null;
    let suppressClick = false;
    const release = () => {
      frame.classList.remove("is-dragging");
      frame.style.removeProperty("transform");
    };
    const onDown = (event: PointerEvent) => {
      suppressClick = false;
      if (!phone.matches || event.button !== 0) return;
      const target = event.target as Element | null;
      if (!target?.closest(".console-edge")) return;
      drag = {
        id: event.pointerId,
        lastTime: event.timeStamp,
        lastX: event.clientX,
        on: false,
        velocity: 0,
        x: event.clientX,
        y: event.clientY,
      };
    };
    // False until the finger commits to a sideways move; one that goes further up or down ends the drag.
    const startSwipe = (current: SwipeDrag, event: PointerEvent, dx: number) => {
      if (Math.abs(dx) < 8) return false;
      if (Math.abs(event.clientY - current.y) > Math.abs(dx)) {
        drag = null;
        return false;
      }
      current.on = true;
      frame.classList.add("is-dragging");
      frame.setPointerCapture(current.id);
      return true;
    };
    const onMove = (event: PointerEvent) => {
      const current = drag;
      if (!current || event.pointerId !== current.id) return;
      const dx = event.clientX - current.x;
      if (!(current.on || startSwipe(current, event, dx))) return;
      frame.style.transform = `translateX(${Math.max(0, dx)}px)`;
      const elapsed = event.timeStamp - current.lastTime;
      if (elapsed > 0) current.velocity = (event.clientX - current.lastX) / elapsed;
      current.lastX = event.clientX;
      current.lastTime = event.timeStamp;
    };
    const onUp = (event: PointerEvent) => {
      const current = drag;
      drag = null;
      if (!current?.on) return;
      suppressClick = true;
      const dx = event.clientX - current.x;
      // A finger that stops sends no more moves, so a hold before release MUST count as no flick.
      const velocity = event.timeStamp - current.lastTime > SWIPE_HOLD_MS ? 0 : current.velocity;
      const closing = dx > 0 && (velocity > 0.25 || (velocity > -0.25 && dx > frame.clientWidth / 4));
      logger.trace("console swipe released", { closing, dx, velocity });
      // The page must return to its place even when a discard prompt holds back the close.
      release();
      if (!closing) return;
      // The console unmounts before the browser turns a short flick into a tap. That tap would land
      // on the page underneath. The detached frame still gets the touchend; cancelling it stops the tap.
      if (event.pointerType !== "mouse")
        frame.addEventListener("touchend", (end) => end.preventDefault(), { once: true });
      onClose();
    };
    // A drag that ends over a button must not also press it.
    const onClickCapture = (event: MouseEvent) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    };
    frame.addEventListener("pointerdown", onDown);
    frame.addEventListener("pointermove", onMove);
    frame.addEventListener("pointerup", onUp);
    frame.addEventListener("pointercancel", onUp);
    frame.addEventListener("click", onClickCapture, true);
    return () => {
      release();
      frame.removeEventListener("pointerdown", onDown);
      frame.removeEventListener("pointermove", onMove);
      frame.removeEventListener("pointerup", onUp);
      frame.removeEventListener("pointercancel", onUp);
      frame.removeEventListener("click", onClickCapture, true);
    };
  }, [frameRef, onClose, open]);
};

export { PHONE_QUERY, useSwipeToClose };
