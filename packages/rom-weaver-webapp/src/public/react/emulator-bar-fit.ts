import { useLayoutEffect, useState, type RefObject } from "react";

/** The smallest touch target, in CSS pixels. */
const MIN_BUTTON_WIDTH = 44;
/** Room beside a label inside its button. */
const LABEL_PADDING = 4;

type BarItemWidth = { id: string; priority: number; width: number };

/**
 * The buttons that fit side by side, taking the lowest priority number first. Every button is as wide as the widest
 * one shown.
 */
const fitBarButtons = (items: readonly BarItemWidth[], available: number): Set<string> => {
  const shown = new Set<string>();
  let widest = MIN_BUTTON_WIDTH;
  for (const { id, width } of [...items].sort((first, second) => first.priority - second.priority)) {
    widest = Math.max(widest, width);
    // A bar that is not laid out yet reports no width.
    if (available > 0 && (shown.size + 1) * widest > available) break;
    shown.add(id);
  }
  return shown;
};

const measureButtons = (bar: HTMLElement) =>
  Array.from(bar.querySelectorAll<HTMLElement>("[data-bar-id]"), (button) => ({
    id: button.dataset.barId ?? "",
    priority: Number(button.dataset.priority),
    width: (button.querySelector<HTMLElement>(".emulator-bar-text")?.scrollWidth ?? 0) + LABEL_PADDING,
  }));

/** Which `data-bar-id` buttons of the bar do not fit. */
const useBarFit = (barRef: RefObject<HTMLElement | null>) => {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set<string>());
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return undefined;
    const hideOverflow = () => {
      const items = measureButtons(bar);
      const style = getComputedStyle(bar);
      const padding = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      const shown = fitBarButtons(items, bar.clientWidth - padding);
      const next = items.filter(({ id }) => !shown.has(id)).map(({ id }) => id);
      setHidden((current) =>
        next.length === current.size && next.every((id) => current.has(id)) ? current : new Set(next),
      );
    };
    hideOverflow();
    // A changed caption or button changes the widths. This runs before the next paint.
    const captions = new MutationObserver(hideOverflow);
    captions.observe(bar, { characterData: true, childList: true, subtree: true });
    const size = typeof ResizeObserver === "function" ? new ResizeObserver(hideOverflow) : undefined;
    size?.observe(bar);
    // A web font that arrives late changes the label widths.
    void document.fonts?.ready.then(hideOverflow);
    return () => {
      captions.disconnect();
      size?.disconnect();
    };
  }, [barRef]);
  return hidden;
};

export { fitBarButtons, useBarFit };
