import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { useUiLocalizer } from "../../settings-context.tsx";
import { join } from "./cx.ts";
import { FitLabel, type FitText } from "./fit-label.tsx";

type ResultButtonProps = {
  busy?: boolean;
  className?: string;
  disabled?: boolean;
  icon: ReactNode;
  id?: string;
  label: FitText;
  note: FitText;
  onClick: () => void;
};

/** A main button of a finished result: what it does, over a short note. */
const ResultButton = ({ busy, className, disabled, icon, id, label, note, onClick }: ResultButtonProps) => (
  <button
    aria-busy={busy || undefined}
    className={join("btn result-btn", className)}
    disabled={disabled || busy}
    id={id}
    onClick={onClick}
    type="button"
  >
    {icon}
    <span className="result-btn-text">
      <span className="result-btn-label">
        <FitLabel {...label} />
      </span>{" "}
      <span className="result-btn-note">
        <FitLabel {...note} />
      </span>
    </span>
  </button>
);

type OpenJob = { openId: string | null; setOpenId: (id: string | null) => void };

/** Which optional job of the enclosing result is open. Null outside one. */
const OpenJobContext = createContext<OpenJob | null>(null);

/** The open state of one optional job. Inside a result, opening a job closes the one before it. */
const useOpenJob = (id: string): [boolean, (open: boolean) => void] => {
  const shared = useContext(OpenJobContext);
  const [ownOpen, setOwnOpen] = useState(false);
  if (!shared) return [ownOpen, setOwnOpen];
  return [shared.openId === id, (open) => shared.setOpenId(open ? id : null)];
};

type ResultSectionsProps = {
  /** The buttons and messages of the run itself. */
  action?: ReactNode;
  /** Optional jobs, each a `SecondaryOutputJob`. */
  jobs?: ReactNode;
  /** Names what `jobs` are for, on its own line. */
  jobsTitle?: string;
  /** Jobs that `jobsTitle` does not describe, above it. */
  leadingJobs?: ReactNode;
  /** Takes the result into another tool. */
  next?: ReactNode;
  startOver?: ReactNode;
};

/** The end of every result, always in this order: main buttons, the support prompt's place, optional jobs. */
const ResultSections = ({ action, jobs, jobsTitle, leadingJobs, next, startOver }: ResultSectionsProps) => {
  const localizer = useUiLocalizer();
  const [openId, setOpenId] = useState<string | null>(null);
  const openJob = useMemo(() => ({ openId, setOpenId }), [openId]);
  const hasActions = !!(action || next || startOver);
  return (
    <>
      {hasActions ? (
        <div className="result-actions">
          <div className="result-actions-row">
            {action}
            {next}
            {startOver}
          </div>
        </div>
      ) : null}
      {hasActions ? <div className="support-prompt-slot" /> : null}
      {jobs ? (
        <OpenJobContext.Provider value={openJob}>
          <div className="result-jobs">
            <div className="result-jobs-row">
              {leadingJobs}
              <span className={jobsTitle ? "result-jobs-title is-heading" : "result-jobs-title"}>
                {jobsTitle ?? localizer.message("ui.result.more")}
              </span>
              {jobs}
            </div>
          </div>
        </OpenJobContext.Provider>
      ) : null}
    </>
  );
};

/** The end of a result that has no output card. */
const ResultCard = (sections: ResultSectionsProps) => (
  <div className="card outcard result-card">
    <ResultSections {...sections} />
  </div>
);

export { ResultButton, ResultCard, ResultSections, type ResultSectionsProps, useOpenJob };
