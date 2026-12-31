import { type RefCallback, useCallback } from "react";
import { useLatestRef } from "./use-latest-ref.ts";

/** How long a notice that closes by itself stays. */
const NOTICE_MS = 10_000;

const ACTIVITY_EVENTS = ["pointermove", "pointerdown", "focusin", "keydown"] as const;

/**
 * Dismisses a notice once it has been on screen for `NOTICE_MS`. Attach the returned ref to its element.
 *
 * The time starts over when `subject` changes, when the visitor uses the notice, and when it comes back on screen. A
 * notice with keyboard focus in it stays. The time also waits while an idle fullscreen player fades its notices out, and
 * while the menu covers them. Without a `subject`, nothing is timed.
 */
const useTimedDismiss = <T extends HTMLElement>(onDismiss: () => void, subject: string | undefined): RefCallback<T> => {
  const onDismissRef = useLatestRef(onDismiss);
  return useCallback(
    (element: T | null) => {
      if (!(element && subject)) return undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let isInView = typeof IntersectionObserver !== "function";
      // The styles take the pointer events away from a notice that is faded out or behind the menu.
      const isHidden = () => getComputedStyle(element).pointerEvents === "none";
      const restart = () => {
        clearTimeout(timer);
        if (isInView && !document.hidden && !isHidden()) timer = setTimeout(close, NOTICE_MS);
      };
      const close = () => {
        if (element.querySelector(":focus-visible")) restart();
        else onDismissRef.current();
      };
      // The view stays mounted while another workflow tab is shown, so its notices go out of view there too.
      const observer = isInView
        ? undefined
        : new IntersectionObserver((entries) => {
            isInView = entries.at(-1)?.isIntersecting === true;
            restart();
          });
      observer?.observe(element);
      const player = element.closest(".emulator-player-shell");
      let wasHidden = isHidden();
      // A touch screen goes idle without a fade, and a wide player shows its menu beside the notice. That MUST NOT start the time over.
      const playerObserver = new MutationObserver(() => {
        if (isHidden() === wasHidden) return;
        wasHidden = !wasHidden;
        restart();
      });
      const stage = element.closest(".emulator-player-stage");
      if (player) playerObserver.observe(player, { attributeFilter: ["data-idle"] });
      if (stage) playerObserver.observe(stage, { attributeFilter: ["class"] });
      restart();
      document.addEventListener("visibilitychange", restart);
      for (const type of ACTIVITY_EVENTS) element.addEventListener(type, restart);
      return () => {
        clearTimeout(timer);
        observer?.disconnect();
        playerObserver.disconnect();
        document.removeEventListener("visibilitychange", restart);
        for (const type of ACTIVITY_EVENTS) element.removeEventListener(type, restart);
      };
    },
    [onDismissRef, subject],
  );
};

export { useTimedDismiss };
