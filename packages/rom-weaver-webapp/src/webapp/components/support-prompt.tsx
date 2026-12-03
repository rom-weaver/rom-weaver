import { useEffect, useState } from "react";
import { subscribeWorkbenchRunFinish, subscribeWorkbenchRunStart } from "../../lib/activity-store.ts";
import { createLogger } from "../../lib/logging.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { guardExternalClick } from "./runtime-status.tsx";
import { BannerDismissButton, useReturnFocus } from "./shell.tsx";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { SUPPORT_OPTIONS, type SupportOptionId } from "./support-options.ts";

const logger = createLogger("support-prompt");

// Set once the reader picks "Don't ask" or follows either link; it never returns after that.
const SUPPORT_PROMPT_DONE_STORAGE_KEY = "rom-weaver-support-prompt-done";

const readSupportPromptDone = () => {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(SUPPORT_PROMPT_DONE_STORAGE_KEY) !== null;
  } catch (error) {
    logger.trace("Unable to read support prompt state", {
      message: error instanceof Error ? error.message : String(error || ""),
    });
    return false;
  }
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
 * Offers a Ko-fi tip and a GitHub star after a successful run. Dismiss hides it until the
 * next one; "Don't ask" or a link ends it.
 */
const SupportPrompt = ({
  confirmExternalNavigation,
}: {
  confirmExternalNavigation?: (href: string) => Promise<boolean>;
}) => {
  const localizer = useUiLocalizer();
  const [open, setOpen] = useState(false);
  const [finished, setFinished] = useState(readSupportPromptDone);
  const { ref, returnFocus } = useReturnFocus();
  useEffect(() => subscribeWorkbenchRunStart(() => setOpen(false)), []);
  useEffect(() => {
    if (finished) return undefined;
    return subscribeWorkbenchRunFinish(() => setOpen(true));
  }, [finished]);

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
  };
  return (
    <aside
      aria-label={localizer.message("ui.support.promptLabel")}
      className={open ? "support-prompt is-open" : "support-prompt"}
      data-testid="rom-weaver-support-prompt"
      hidden={!open}
      inert={!open}
      ref={ref}
    >
      <p className="support-prompt-text">
        <b>{localizer.message("ui.support.promptTitle")}</b> {localizer.message("ui.support.promptDetail")}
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
};

export { SupportPrompt };
