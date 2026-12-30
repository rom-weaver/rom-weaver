import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { subscribeWorkbenchRunFinish, subscribeWorkbenchRunStart } from "../../lib/activity-store.ts";
import { createLogger } from "../../lib/logging.ts";
import { join } from "../../public/react/components/ds/cx.ts";
import { FitLabel } from "../../public/react/components/ds/fit-label.tsx";
import { prefersReducedMotion } from "../../public/react/components/ds/flat-transition.ts";
import { useRomWeaverSettings, useUiLocalizer } from "../../public/react/settings-context.tsx";
import { BannerDismissButton, useReturnFocus } from "./shell.tsx";
import { PROMPT_OPTIONS, type SupportOptionId } from "./support-options.ts";

const logger = createLogger("support-prompt");

// Set once the reader picks "Don't ask" or follows either link. The prompt then stays
// hidden until the Settings switch is turned back on.
const SUPPORT_PROMPT_DONE_STORAGE_KEY = "rom-weaver-support-prompt-done";

/**
 * "Don't ask" also turns off supportPromptEnabled (webapp.ts listens). The Settings
 * switch then shows it as off and can bring it back.
 */
const SUPPORT_PROMPT_OFF_EVENT = "rom-weaver:support-prompt-off";

const readSupportPromptDoneReason = () => {
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(SUPPORT_PROMPT_DONE_STORAGE_KEY);
  } catch (error) {
    logger.trace("Unable to read support prompt state", {
      message: error instanceof Error ? error.message : String(error || ""),
    });
    return null;
  }
};

const clearSupportPromptDone = () => {
  try {
    localStorage.removeItem(SUPPORT_PROMPT_DONE_STORAGE_KEY);
  } catch (error) {
    logger.trace("Unable to clear support prompt state", {
      message: error instanceof Error ? error.message : String(error || ""),
    });
  }
};

const turnOffSupportPromptSetting = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(SUPPORT_PROMPT_OFF_EVENT));
};

type SupportPromptDoneReason = SupportOptionId | "never";

const writeSupportPromptDone = (reason: SupportPromptDoneReason) => {
  try {
    localStorage.setItem(SUPPORT_PROMPT_DONE_STORAGE_KEY, reason);
    logger.debug("Support prompt finished", { reason });
  } catch (error) {
    logger.trace("Unable to persist support prompt state", {
      message: error instanceof Error ? error.message : String(error || ""),
    });
  }
};

/**
 * The slot under the finished run's download (output-card.tsx), where the reader already
 * looks. A card that offers a download wins. A workflow with no visible output card
 * gets none, and the prompt floats instead.
 */
const findInlineSlot = (): HTMLElement | null => {
  if (typeof document === "undefined") return null;
  const visible = [...document.querySelectorAll<HTMLElement>(".support-prompt-slot")].filter((slot) => {
    const card = slot.parentElement;
    return Boolean(card && card.getClientRects().length > 0 && !card.closest("[hidden], [inert], .cks:not(.is-open)"));
  });
  return (
    visible.find((slot) =>
      slot.parentElement?.querySelector(":scope > .result-actions :is(.download-btn, .weave-share[data-downloadable])"),
    ) ??
    visible[0] ??
    null
  );
};

/**
 * Offers a Ko-fi tip and a GitHub star after a successful run. Dismiss hides it until the
 * next one; "Don't ask", a link or the Settings switch ends it.
 */
const SupportPrompt = () => {
  const localizer = useUiLocalizer();
  const enabled = useRomWeaverSettings().supportPromptEnabled !== false;
  const [open, setOpen] = useState(false);
  const [finished, setFinished] = useState(() => readSupportPromptDoneReason() !== null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const wasEnabled = useRef(enabled);
  const { ref, returnFocus } = useReturnFocus();
  // A "Don't ask" from before the setting existed turns the switch off, so Settings matches.
  useEffect(() => {
    if (readSupportPromptDoneReason() === "never" && wasEnabled.current) turnOffSupportPromptSetting();
  }, []);
  // Turning the switch back on asks again, even after "Don't ask" or a link.
  useEffect(() => {
    if (enabled && !wasEnabled.current) {
      clearSupportPromptDone();
      setFinished(false);
    }
    if (!enabled) setOpen(false);
    wasEnabled.current = enabled;
  }, [enabled]);
  useEffect(() => subscribeWorkbenchRunStart(() => setOpen(false)), []);
  useEffect(() => {
    if (finished || !enabled) return undefined;
    return subscribeWorkbenchRunFinish(() => {
      setSlot(findInlineSlot());
      setOpen(true);
    });
  }, [enabled, finished]);
  // An inline card can open below the fold; `nearest` moves the page only as far as it must.
  useEffect(() => {
    if (!(open && slot)) return;
    const placed = slot.querySelector<HTMLElement>(".support-prompt");
    placed?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "nearest" });
  }, [open, slot]);

  // Stays mounted after it finishes, so the closing transition can play.
  const close = () => {
    returnFocus();
    setOpen(false);
  };
  const finish = (reason: SupportPromptDoneReason) => {
    writeSupportPromptDone(reason);
    close();
    setFinished(true);
    if (reason === "never") turnOffSupportPromptSetting();
  };
  const inline = Boolean(slot?.isConnected);
  const card = (
    <aside
      aria-label={localizer.message("ui.support.promptLabel")}
      className={join("support-prompt", inline && "is-inline", open && "is-open")}
      data-testid="rom-weaver-support-prompt"
      hidden={!open}
      inert={!open}
      ref={ref}
    >
      <p className="support-prompt-text">
        <b>{localizer.message("ui.support.promptTitle")}</b>{" "}
        <span className="support-prompt-detail-wide">{localizer.message("ui.support.promptDetail")} </span>
        {localizer.message("ui.support.promptDetailShort")}
      </p>
      <div className="support-prompt-actions">
        {PROMPT_OPTIONS.map((option, index) => (
          <a
            className={`btn slim support-prompt-${option.id}${index === 0 ? " primary" : ""}`}
            href={option.href}
            key={option.id}
            onClick={() => finish(option.id)}
            rel="noreferrer"
            target="_blank"
          >
            <option.icon aria-hidden="true" />
            <FitLabel
              full={localizer.message(option.label)}
              short={option.shortLabel ? localizer.message(option.shortLabel) : undefined}
            />
          </a>
        ))}
        <button className="btn slim ghost support-prompt-never" onClick={() => finish("never")} type="button">
          {localizer.message("ui.support.never")}
        </button>
      </div>
      <BannerDismissButton label={localizer.message("ui.common.dismiss")} onDismiss={close} />
    </aside>
  );
  return inline && slot ? createPortal(card, slot) : card;
};

export { SUPPORT_PROMPT_OFF_EVENT, SupportPrompt };
