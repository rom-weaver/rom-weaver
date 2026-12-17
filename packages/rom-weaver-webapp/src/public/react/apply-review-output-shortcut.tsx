import { ArrowDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "./components/ds/flat-transition.ts";
import { useUiLocalizer } from "./settings-context.tsx";

const APPLY_BUTTON_ID = "rom-weaver-button-apply";
/** How long a tap keeps the shortcut down while its smooth scroll is still on the way. */
const SCROLL_SETTLE_MS = 1000;

/** `.dock-pad` is the in-flow spacer that carries the fixed phone dock's height; it is 0 without the dock. */
const dockHeight = () => document.querySelector(".rw-app .dock-pad")?.getBoundingClientRect().height ?? 0;

/**
 * Whether the Apply button sits below the part of the screen the phone dock
 * leaves visible. Without the dock (desktop) the shortcut never shows: the
 * output step sits beside the patch list there.
 */
const applyButtonBelowDock = () => {
  const dock = dockHeight();
  if (!dock) return false;
  const button = document.getElementById(APPLY_BUTTON_ID);
  if (!button) return false;
  return button.getBoundingClientRect().top > window.innerHeight - dock;
};

/**
 * A phone shortcut above the bottom tabs that brings step 4 into view once the
 * files are ready but a long patch list has pushed "Apply & download" off the
 * screen. It only moves to the output step and puts focus on the Apply button;
 * applying still takes its own tap.
 */
function ReviewOutputShortcut({ ready }: { ready: boolean }) {
  const localizer = useUiLocalizer();
  const [hidden, setHidden] = useState(true);
  const settlingUntil = useRef(0);

  useEffect(() => {
    if (!ready) {
      setHidden(true);
      return undefined;
    }
    let frame = 0;
    const measure = () => {
      frame = 0;
      // Mid-scroll the button is still below the dock; the shortcut must not
      // flash back while the tap's own scroll is on the way.
      if (performance.now() < settlingUntil.current) return;
      setHidden(!applyButtonBelowDock());
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // Cards opening, notices and the output step itself change the page's
    // height without a scroll, so a resize of the page re-measures too.
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    observer?.observe(document.body);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [ready]);

  if (!ready || hidden) return null;

  const reviewOutput = () => {
    const button = document.getElementById(APPLY_BUTTON_ID);
    if (!button) return;
    // The run button's scroll margin keeps it clear of the dock, and ending the
    // scroll on it leaves the filename and format fields just above it.
    button.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "end" });
    button.focus({ preventScroll: true });
    settlingUntil.current = performance.now() + SCROLL_SETTLE_MS;
    setHidden(true);
  };

  return (
    <button
      className="btn primary review-output"
      id="rom-weaver-button-review-output"
      onClick={reviewOutput}
      type="button"
    >
      <ArrowDown aria-hidden="true" />
      {localizer.message("ui.apply.reviewOutput")}
    </button>
  );
}

export { ReviewOutputShortcut };
