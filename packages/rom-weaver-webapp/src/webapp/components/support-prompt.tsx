import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { subscribeWorkbenchRunFinish, subscribeWorkbenchRunStart } from "../../lib/activity-store.ts";
import { createLogger } from "../../lib/logging.ts";
import { join } from "../../public/react/components/ds/cx.ts";
import { prefersReducedMotion } from "../../public/react/components/ds/flat-transition.ts";
import { useRomWeaverSettings, useUiLocalizer } from "../../public/react/settings-context.tsx";
import { guardExternalClick } from "./runtime-status.tsx";
import { BannerDismissButton, useReturnFocus } from "./shell.tsx";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { SUPPORT_OPTIONS, type SupportOptionId } from "./support-options.ts";

const logger = createLogger("support-prompt");

// Set once the reader picks "Don't ask" or follows either link; it never returns after that,
// until the Settings switch is turned back on.
const SUPPORT_PROMPT_DONE_STORAGE_KEY = "rom-weaver-support-prompt-done";

/**
 * "Don't ask" also turns off the supportPromptEnabled setting (webapp.ts listens), so the
 * Settings switch shows it as off and can bring it back.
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

// The card keeps two short-label links, so they fit one row on most phones.
// Monthly sponsoring is in the Support dialog.
const PROMPT_LABELS: Partial<Record<SupportOptionId, MessageId>> = {
  kofi: "ui.support.coffeeShort",
  star: "ui.support.starShort",
};
const PROMPT_OPTIONS = SUPPORT_OPTIONS.flatMap((option) => {
  const label = PROMPT_LABELS[option.id];
  return label ? [{ ...option, label }] : [];
});

/**
 * The slot under the download the finished run offers (output-card.tsx), so the prompt lands
 * where the reader is already looking. A card that offers a download wins; a workflow with no
 * visible output card gets none, and the prompt floats instead.
 */
const findInlineSlot = (): HTMLElement | null => {
  if (typeof document === "undefined") return null;
  const visible = [...document.querySelectorAll<HTMLElement>(".support-prompt-slot")].filter((slot) => {
    const card = slot.parentElement;
    return Boolean(card && card.getClientRects().length > 0 && !card.closest("[hidden], [inert]"));
  });
  return visible.find((slot) => slot.parentElement?.querySelector(".download-btn")) ?? visible[0] ?? null;
};

/**
 * Offers a Ko-fi tip and a GitHub star after a successful run. Dismiss hides it until the
 * next one; "Don't ask", a link or the Settings switch ends it.
 */
const SupportPrompt = ({
  confirmExternalNavigation,
}: {
  confirmExternalNavigation?: (href: string) => Promise<boolean>;
}) => {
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

  // Finishes only once the link really opens, not when the leave-page question is declined.
  const confirmThenFinish = async (href: string, reason: SupportOptionId) => {
    const accepted = confirmExternalNavigation ? await confirmExternalNavigation(href) : true;
    if (accepted) finish(reason);
    return accepted;
  };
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
        <span aria-hidden="true">🎉</span>{" "}
        <span className="support-prompt-detail-wide">{localizer.message("ui.support.promptDetail")}</span>
        <span className="support-prompt-detail-narrow">{localizer.message("ui.support.promptDetailShort")}</span>
      </p>
      <div className="support-prompt-actions">
        {PROMPT_OPTIONS.map((option, index) => (
          <a
            className={`btn slim support-prompt-${option.id}${index === 0 ? " primary" : ""}`}
            href={option.href}
            key={option.id}
            onClick={(event) => guardExternalClick(event, option.href, (href) => confirmThenFinish(href, option.id))}
            rel="noreferrer"
            target="_blank"
          >
            <option.icon aria-hidden="true" />
            {localizer.message(option.label)}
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
