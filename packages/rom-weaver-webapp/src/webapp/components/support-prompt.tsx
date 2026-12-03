import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getWorkbenchActivity, subscribeWorkbenchActivity } from "../../lib/activity-store.ts";
import { createLogger } from "../../lib/logging.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { guardExternalClick } from "./runtime-status.tsx";
import { BannerDismissButton } from "./shell.tsx";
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

const isWorking = (state: string) => state === "running" || state === "staging";

// The card keeps to two links with short labels, so all three buttons share one row on phones;
// monthly sponsoring lives in the Support dialog.
const PROMPT_LABELS: Partial<Record<SupportOptionId, MessageId>> = {
  kofi: "ui.support.coffeeShort",
  star: "ui.support.starShort",
};
const PROMPT_OPTIONS = SUPPORT_OPTIONS.flatMap((option) => {
  const label = PROMPT_LABELS[option.id];
  return label ? [{ ...option, label }] : [];
});

/**
 * After a run finishes, offers a Ko-fi tip and a GitHub star in one corner card. It hides
 * while the next run works. Dismiss closes it until a later run finishes; "Don't ask"
 * or either link stops it for good.
 */
const SupportPrompt = ({
  confirmExternalNavigation,
}: {
  confirmExternalNavigation?: (href: string) => Promise<boolean>;
}) => {
  const localizer = useUiLocalizer();
  const activity = useSyncExternalStore(subscribeWorkbenchActivity, getWorkbenchActivity, getWorkbenchActivity);
  const [open, setOpen] = useState(false);
  const [finished, setFinished] = useState(readSupportPromptDone);
  const previousState = useRef(activity.state);
  useEffect(() => {
    const wasWorking = isWorking(previousState.current);
    previousState.current = activity.state;
    if (isWorking(activity.state)) setOpen(false);
    else if (wasWorking && activity.state === "done" && !finished) setOpen(true);
  }, [activity.state, finished]);

  // Stays mounted after it finishes, so the closing transition can play.
  const finish = (reason: SupportPromptDoneReason) => {
    writeSupportPromptDone(reason);
    setOpen(false);
    setFinished(true);
  };
  return (
    <aside
      aria-label={localizer.message("ui.support.promptLabel")}
      className={open ? "support-prompt is-open" : "support-prompt"}
      data-testid="rom-weaver-support-prompt"
      hidden={!open}
      inert={!open}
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
            onClick={(event) => {
              finish(option.id);
              guardExternalClick(event, option.href, confirmExternalNavigation);
            }}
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
      <BannerDismissButton label={localizer.message("ui.common.dismiss")} onDismiss={() => setOpen(false)} />
    </aside>
  );
};

export { SupportPrompt };
