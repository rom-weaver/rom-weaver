import type { KeyboardEvent, PointerEvent } from "react";

const HOLD_KEYS = new Set([" ", "Enter"]);

/**
 * The handlers of a button that acts while it is held, by pointer or by Space or Enter. `fromPointer` is true when a
 * pointer ends the hold.
 */
const holdToPressProps = (hold: (held: boolean, fromPointer: boolean) => void) => ({
  onBlur: () => hold(false, false),
  onKeyDown: (event: KeyboardEvent) => {
    if (!event.repeat && HOLD_KEYS.has(event.key)) hold(true, false);
  },
  onKeyUp: (event: KeyboardEvent) => {
    if (HOLD_KEYS.has(event.key)) hold(false, false);
  },
  onPointerCancel: () => hold(false, true),
  onPointerDown: () => hold(true, false),
  onPointerLeave: (event: PointerEvent) => {
    if (event.buttons) hold(false, true);
  },
  onPointerUp: () => hold(false, true),
});

export { holdToPressProps };
