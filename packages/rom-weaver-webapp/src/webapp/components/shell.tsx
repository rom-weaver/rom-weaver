import { X } from "lucide-react";
import { type ReactNode, useCallback, useRef } from "react";
import { join } from "./shell-common.tsx";
import type { WorkflowTab } from "./shell-nav.tsx";
import type { OfflineWarmupDisplayProgress, RuntimeState } from "./runtime-status.tsx";
import {
  RUNTIME_MESSAGES,
  RUNTIME_STATES,
  RuntimeGlyph,
  describeWarmupUnit,
  installingRuntimeLabel,
  offlineWarmupPercent,
  resolveRuntimeState,
} from "./runtime-status.tsx";
import { Masthead } from "./masthead.tsx";

const readPwaState = () => {
  const displayModes = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"];
  const displayModeMatches =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? displayModes.some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches)
      : false;
  const iosStandalone =
    typeof navigator !== "undefined" && (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return displayModeMatches || iosStandalone;
};

/** One motion gate for every programmatic scroll and animation in the chrome. */
const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * CSS-only slide reveal wrapper (banners). JS only flips hidden + is-open + inert. `.reveal` sets
 * display:grid so it can animate, which overrides `hidden`; `inert` is what actually removes a closed
 * banner (and its stale live-region text) from the accessibility tree.
 */
const Reveal = ({ open, children }: { open: boolean; children: ReactNode }) => (
  <div className={join("reveal", open && "is-open")} hidden={!open} inert={!open}>
    {children}
  </div>
);

/**
 * Returns focus to where it entered the banner. Put `ref` on the banner's root, and call `returnFocus`
 * before the banner closes.
 */
const useReturnFocus = () => {
  const rootRef = useRef<HTMLElement | null>(null);
  const originRef = useRef<HTMLElement | null>(null);
  const ref = useCallback((root: HTMLElement | null) => {
    rootRef.current = root;
    if (!root) return undefined;
    // The element that last lost focus to nowhere, such as when the window lost focus.
    let leftToNowhere: EventTarget | null = null;
    const rememberLeaving = (event: FocusEvent) => {
      leftToNowhere = event.relatedTarget ? null : event.target;
    };
    const rememberOrigin = (event: FocusEvent) => {
      const from = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
      const isRefocus = !from && event.target === leftToNowhere;
      if (isRefocus || (from && root.contains(from))) return;
      // Focus from the page body has no element to go back to.
      originRef.current = from;
    };
    root.addEventListener("focusout", rememberLeaving);
    root.addEventListener("focusin", rememberOrigin);
    return () => {
      root.removeEventListener("focusout", rememberLeaving);
      root.removeEventListener("focusin", rememberOrigin);
      rootRef.current = null;
    };
  }, []);
  const returnFocus = useCallback(() => {
    const origin = originRef.current;
    if (origin?.isConnected && rootRef.current?.contains(document.activeElement)) origin.focus({ preventScroll: true });
  }, []);
  return { ref, returnFocus };
};

const BannerDismissButton = ({ label, onDismiss }: { label: string; onDismiss: () => void }) => (
  <button aria-label={label} className="banner-x" onClick={onDismiss} title={label} type="button">
    <X aria-hidden="true" />
  </button>
);

export type { OfflineWarmupDisplayProgress, RuntimeState, WorkflowTab };
export {
  BannerDismissButton,
  describeWarmupUnit,
  installingRuntimeLabel,
  Masthead,
  offlineWarmupPercent,
  prefersReducedMotion,
  readPwaState,
  Reveal,
  RUNTIME_MESSAGES,
  resolveRuntimeState,
  RUNTIME_STATES,
  RuntimeGlyph,
  useReturnFocus,
};
