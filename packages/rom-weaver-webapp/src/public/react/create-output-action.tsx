import { Download, GitCompare, Stamp } from "lucide-react";
import type { FileProgressProps } from "./components/ds/feedback.tsx";
import { OutputRunAction } from "./components/ds/workflow-output-step.tsx";
import { type CompletedCreateOutput, getCompletedDownloadMeta } from "./create-patch-output-model.ts";
import { useUiLocalizer } from "./settings-context.tsx";

const getRunIcon = (busy: boolean, completed: boolean) => {
  if (completed) return <Download aria-hidden="true" />;
  return busy ? undefined : <GitCompare aria-hidden="true" />;
};

const getRunProgress = ({
  busy,
  onCancel,
  progressProps,
  progressRole,
  queued,
  waitingProgressProps,
}: {
  busy: boolean;
  onCancel: () => void;
  progressProps: FileProgressProps | null;
  progressRole?: string;
  queued: boolean;
  waitingProgressProps: FileProgressProps | null;
}): FileProgressProps | null => {
  if (queued) {
    return waitingProgressProps ? { ...waitingProgressProps, cancelLabel: "Cancel queued create", onCancel } : null;
  }
  return busy && progressProps && progressRole !== "input"
    ? { ...progressProps, cancelLabel: "Cancel patch creation", onCancel }
    : null;
};

/** The Create output step's run button: create, then download the patch or try it in Apply. */
const CreateOutputAction = ({
  busy,
  canTryPatch,
  completedOutput,
  disabled,
  onCancelProgress,
  onRun,
  onTryPatch,
  progressProps,
  progressRole,
  queued,
  waitingProgressProps,
}: {
  busy: boolean;
  /** The finished patch can go straight to Apply. */
  canTryPatch: boolean;
  completedOutput: CompletedCreateOutput | null;
  disabled: boolean;
  onCancelProgress: () => void;
  onRun: () => void;
  onTryPatch: () => void;
  progressProps: FileProgressProps | null;
  progressRole?: string;
  queued: boolean;
  waitingProgressProps: FileProgressProps | null;
}) => {
  const localizer = useUiLocalizer();
  const next = canTryPatch
    ? {
        icon: <Stamp aria-hidden="true" />,
        id: "patch-builder-button-try",
        label: localizer.message("ui.finished.tryPatch"),
        onClick: onTryPatch,
      }
    : undefined;
  return (
    <OutputRunAction
      disabled={disabled}
      download={completedOutput ? getCompletedDownloadMeta(completedOutput) : undefined}
      finished={
        completedOutput
          ? { fileName: completedOutput.fileName, next, saveStarted: completedOutput.saveStarted }
          : undefined
      }
      icon={getRunIcon(busy, !!completedOutput)}
      id="patch-builder-button-create"
      onClick={onRun}
      progress={getRunProgress({
        busy,
        onCancel: onCancelProgress,
        progressProps,
        progressRole,
        queued,
        waitingProgressProps,
      })}
    >
      {localizer.message("ui.create.run")}
    </OutputRunAction>
  );
};

export { CreateOutputAction };
