import type { TrimMode } from "../../lib/trim/trim-output-name.ts";
import type { TrimWorkflowSourceState } from "../../types/trim-workflow.ts";
import { stagePercent, stageStatusLabel } from "./components/ds/staging-meta.tsx";
import type { BinarySource } from "./patcher-form.ts";
import { hasSourceQueueWarning } from "./workflow-form-utils.ts";
import {
  toWorkflowChecksumProgressProps,
  type toWorkflowFileProgressProps,
  type WorkflowFormProgressState,
} from "./workflow-run-hooks.ts";

/** Pure projections of the Trim form's state: its mode, what may run, and its source card's progress. */

/** The user's pick for this source, else restore for a ROM that is already trimmed. */
const resolveTrimMode = (
  sourceState: TrimWorkflowSourceState | null,
  choice: { mode: TrimMode; source: BinarySource } | null,
  source: BinarySource | null,
): TrimMode => {
  if (sourceState?.restoreSupported !== true) return "trim";
  if (choice && choice.source === source) return choice.mode;
  return sourceState.paddingTrimmed ? "restore" : "trim";
};

/** The format the caller or the user asked for, or "" to leave the choice to the settings. */
const getRequestedOutputFormat = ({
  configuredFormat,
  isEdited,
  pickedFormat,
}: {
  configuredFormat: string | undefined;
  isEdited: boolean;
  pickedFormat: string;
}) => configuredFormat ?? (isEdited ? pickedFormat : "");

const getTrimReadiness = ({
  busy,
  disabled,
  hasOutput,
  progressStage,
  source,
  sourceFailed,
  sourceStaging,
  sourceState,
  trimQueued,
}: {
  busy: boolean;
  disabled: boolean;
  hasOutput: boolean;
  progressStage: string | undefined;
  source: BinarySource | null;
  sourceFailed: boolean;
  sourceStaging: boolean;
  sourceState: TrimWorkflowSourceState | null;
  trimQueued: boolean;
}) => {
  const trimSourceReady = !!source && sourceState?.status === "ready";
  const trimPreparationPending = sourceStaging || progressStage === "input" || (!!source && !sourceState);
  const trimUnsupported = sourceState?.trimSupported === false;
  const hasRunAction = busy || hasOutput || !!source;
  return {
    actionDisabled: disabled || trimQueued || !hasRunAction || (trimUnsupported && !busy),
    trimPreparationPending,
    // A click queued while the source stages is dropped once the support probe flags the input.
    trimQueueBlocked: sourceFailed || hasSourceQueueWarning(sourceState) || trimUnsupported,
    trimReady: trimSourceReady && !trimPreparationPending,
    trimSourceEmpty: !(source || trimPreparationPending),
  };
};

/**
 * Staging treatment shared with the apply form: the resolved card stays mounted
 * and a slim determinate bar on its top edge + a status on the meta line carry
 * progress, rather than swapping the whole card for a bordered progress panel.
 */
const getTrimSourceStaging = ({
  busy,
  progress,
  progressProps,
  sourceStaging,
  sourceState,
  waitingProgressProps,
}: {
  busy: boolean;
  progress: WorkflowFormProgressState | null;
  progressProps: ReturnType<typeof toWorkflowFileProgressProps>;
  sourceStaging: boolean;
  sourceState: TrimWorkflowSourceState | null;
  waitingProgressProps: ReturnType<typeof toWorkflowFileProgressProps>;
}) => {
  const isRunReadingInput = progress?.stage === "input" && progress.role === "input";
  const showInputProgress = sourceStaging || (busy && !!progressProps && isRunReadingInput);
  const checksumProgress = progress?.stage === "checksum" ? progress : null;
  const checksumProps = toWorkflowChecksumProgressProps(checksumProgress);
  const inputProgressProps = showInputProgress ? progressProps || waitingProgressProps : null;
  return {
    checksumProps,
    stageBytes: sourceState?.size ?? sourceState?.sourceSize,
    stageLabel: stageStatusLabel("Checksumming", !checksumProgress && showInputProgress),
    stagePct: stagePercent(checksumProgress ? checksumProps : inputProgressProps),
    staging: showInputProgress || !!checksumProgress,
  };
};

/** The staged ROM as the compression panel reads it. */
const createTrimCompressSource = (
  source: BinarySource | null,
  sourceState: TrimWorkflowSourceState | null,
  fileName: string,
): Record<string, unknown> | null => {
  if (!source) return null;
  return {
    ...(source as unknown as Record<string, unknown>),
    ...(sourceState?.chdMode ? { metadata: { mode: sourceState.chdMode } } : {}),
    fileName,
  };
};

export { createTrimCompressSource, getRequestedOutputFormat, getTrimReadiness, getTrimSourceStaging, resolveTrimMode };
