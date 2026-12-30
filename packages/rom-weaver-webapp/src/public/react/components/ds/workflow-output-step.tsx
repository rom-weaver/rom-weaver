import type { ReactNode } from "react";
import type { Localizer } from "../../../../presentation/localization/index.ts";
import { useUiLocalizer } from "../../settings-context.tsx";
import { FinishedNote, isKnownSaved } from "./finished-note.tsx";
import { type DownloadMeta, FileProgress, type FileProgressProps, RunButton } from "./feedback.tsx";
import type { FitText } from "./fit-label.tsx";
import { StepSection } from "./layout.tsx";
import { OutputCard, type OutputCardProps } from "./output-card.tsx";
import { ResultButton } from "./result-actions.tsx";

type WorkflowOutputStepProps = OutputCardProps & {
  collapse?: {
    collapsed: boolean;
    label: string;
    onToggle: () => void;
  };
  fault?: boolean;
  /** Right-aligned header control, such as a mode toggle. */
  headerExtra?: ReactNode;
  id?: string;
  info?: ReactNode;
  meta?: ReactNode;
  notice?: ReactNode;
  num: string;
  /** Fields and messages that follow the output card. */
  secondary?: ReactNode;
  title: ReactNode;
  woven?: boolean;
};

/** A button that carries the finished file into the next job. */
type NextAction = { icon: ReactNode; id: string; label: string; note: FitText; onClick: () => void };

/** The progress bar that stands in for the run button. Reading the input shows on the input card instead. */
const getOutputRunProgress = ({
  busy,
  cancelLabel,
  isReadingInput,
  onCancel,
  progressProps,
  queued,
  queuedCancelLabel,
  waitingProgressProps,
}: {
  busy: boolean;
  cancelLabel: string;
  isReadingInput: boolean;
  onCancel: () => void;
  progressProps: FileProgressProps | null;
  queued: boolean;
  queuedCancelLabel: string;
  waitingProgressProps: FileProgressProps | null;
}): FileProgressProps | null => {
  if (queued) {
    return waitingProgressProps ? { ...waitingProgressProps, cancelLabel: queuedCancelLabel, onCancel } : null;
  }
  return busy && progressProps && !isReadingInput ? { ...progressProps, cancelLabel, onCancel } : null;
};

type OutputRunActionProps = {
  children: ReactNode;
  disabled?: boolean;
  download?: DownloadMeta;
  /** The finished file. It adds the done line, and once the file is saved the button offers another copy. */
  finished?: { fileName: string; next?: NextAction; saveStarted?: boolean };
  icon?: ReactNode;
  id?: string;
  onClick?: () => void;
  progress?: FileProgressProps | null;
  title?: string;
};

const WorkflowOutputStep = ({
  fault,
  collapse,
  headerExtra,
  id,
  info,
  meta,
  notice,
  num,
  secondary,
  title,
  woven,
  ...output
}: WorkflowOutputStepProps) => (
  <StepSection
    collapse={collapse}
    fault={fault}
    headerExtra={headerExtra}
    id={id}
    info={info}
    meta={meta}
    num={num}
    title={title}
    woven={woven}
  >
    <OutputCard {...output} />
    {notice}
    {secondary}
  </StepSection>
);

/** The button after the file is saved: the size sits at the end of the first line, the kind of file under it. */
const describeAnotherCopy = (download: DownloadMeta, localizer: Localizer): DownloadMeta => ({
  action: localizer.message("ui.finished.downloadAgain"),
  name: [
    download.format,
    download.savedSize ? localizer.message("ui.output.savedSize", { size: download.savedSize }) : "",
    download.ratio,
  ]
    .filter(Boolean)
    .join(" · "),
  total: download.size,
});

const OutputRunAction = ({
  children,
  disabled,
  download,
  finished,
  icon,
  id,
  onClick,
  progress,
  title,
}: OutputRunActionProps) => {
  const localizer = useUiLocalizer();
  if (progress) return <FileProgress {...progress} run />;
  const saved = !!finished && !!download && isKnownSaved(finished.saveStarted);
  // The download leads, saved or not. The next job follows it.
  const next = finished?.next;
  return (
    <>
      {finished && download ? <FinishedNote fileName={finished.fileName} saveStarted={finished.saveStarted} /> : null}
      <RunButton
        ariaLabel={saved ? localizer.message("ui.output.downloadFileAgain", { name: finished.fileName }) : undefined}
        disabled={disabled}
        download={saved ? describeAnotherCopy(download, localizer) : download}
        icon={icon}
        id={id}
        onClick={onClick}
        title={title}
      >
        {children}
      </RunButton>
      {next ? (
        <ResultButton
          className="go"
          icon={next.icon}
          id={next.id}
          label={{ full: next.label }}
          note={next.note}
          onClick={next.onClick}
        />
      ) : null}
    </>
  );
};

export { getOutputRunProgress, OutputRunAction, WorkflowOutputStep };
