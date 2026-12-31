import { canTestOriginal, testOriginal, type PickedEntry, toPickedEntry } from "./test-original.ts";
import { WorkflowErrorMessage } from "./workflow-error-message.tsx";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { Notice } from "./components/ds/feedback.tsx";
import { StageStatus, stageBarValue, stagePercent, stageStatusLabel } from "./components/ds/staging-meta.tsx";
import type { CreatePatchFormViewModel } from "./create-patch-form-view.tsx";
import {
  type CreateDisplaySourceState,
  getChecksumTimingLabel,
  getDisplaySourceChecksums,
  getDisplaySourceChecksumTiming,
  getDisplaySourceIdentification,
  getDisplaySourceInfo,
  isChecksumProgress,
} from "./create-patch-output-model.ts";
import type { BinarySource } from "./patcher-form.ts";
import {
  formatElapsedMs,
  getSourceNoticeLevel,
  getSourceNoticeCode,
  getSourceNoticeMessage,
  hasSourceQueueWarning,
} from "./workflow-form-utils.ts";
import {
  toWorkflowChecksumProgressProps,
  type toWorkflowFileProgressProps,
  type WorkflowFormProgressState,
} from "./workflow-run-hooks.ts";

/** Build an Original or Modified source row from staged data and runtime notices. */

type CreateSourceStepRuntimeNotice = {
  message: string;
  messagePlacement: "modified" | "original" | "output" | null;
  errorCode: string;
  messageDismissible: boolean;
  clearWorkflowMessage: () => void;
};

type CreateSourceStepOptions = {
  num: string;
  role: "modified" | "original";
  title: string;
  file: BinarySource | null;
  fileName: string;
  sourceState: CreateDisplaySourceState | null;
  removeLabel: string;
  onClear: () => void;
  testLabel?: string;
  sourceProgress?: ReturnType<typeof toWorkflowFileProgressProps>;
  checksumProgress?: WorkflowFormProgressState | null;
  runtimeNotice: CreateSourceStepRuntimeNotice;
};

/** The card's Test button, offered once the source is staged and a bundled core can play it. */
const testButtonProps = (
  { file, fileName, testLabel }: Pick<CreateSourceStepOptions, "file" | "fileName" | "testLabel">,
  staging: boolean,
  picked: PickedEntry,
) =>
  file && !staging && testLabel && canTestOriginal(undefined, fileName)
    ? { onTest: () => void testOriginal(file, picked), testLabel }
    : {};

/** The row's own notice: the workflow message placed on it, else the staged source's warning. */
const renderSourceNotice = (
  role: "modified" | "original",
  sourceState: CreateDisplaySourceState | null,
  runtimeNotice: CreateSourceStepRuntimeNotice,
) => {
  const { message, messagePlacement, errorCode, messageDismissible, clearWorkflowMessage } = runtimeNotice;
  if (message && messagePlacement === role) {
    return (
      <Notice
        copyDetails
        id={`patch-builder-${role}-error-message`}
        level={errorCode === "AMBIGUOUS_SELECTION" ? "warn" : "error"}
        onDismiss={messageDismissible ? clearWorkflowMessage : undefined}
      >
        <WorkflowErrorMessage message={message} />
      </Notice>
    );
  }
  const sourceNoticeMessage = getSourceNoticeMessage(sourceState);
  if (!sourceNoticeMessage) return null;
  return (
    <Notice copyDetails id={`patch-builder-${role}-error-message`} level={getSourceNoticeLevel(sourceState)}>
      <WorkflowErrorMessage code={getSourceNoticeCode(sourceState)} message={sourceNoticeMessage} />
    </Notice>
  );
};

const getSourceCardState = (sourceState: CreateDisplaySourceState | null) => {
  if (hasSourceQueueWarning(sourceState)) return "bad";
  return sourceState?.status === "ready" ? "ok" : undefined;
};

const buildCreateSourceStep = ({
  num,
  role,
  title,
  file,
  fileName,
  sourceState,
  removeLabel,
  onClear,
  testLabel,
  sourceProgress = null,
  checksumProgress = null,
  runtimeNotice,
}: CreateSourceStepOptions): CreatePatchFormViewModel["originalStep"] => {
  const displayInfo = getDisplaySourceInfo(sourceState, fileName);
  const identification = getDisplaySourceIdentification(sourceState);
  const sourceChecksumProgress = isChecksumProgress(checksumProgress) ? checksumProgress : null;
  // Staging treatment shared with the apply form: the resolved card stays mounted
  // and a slim determinate bar on its top edge + a status on the meta line carry
  // progress, rather than swapping the whole card for a bordered progress panel.
  const checksumProps = toWorkflowChecksumProgressProps(sourceChecksumProgress);
  const staging = !!sourceProgress || !!sourceChecksumProgress;
  const stagingProgress = sourceChecksumProgress ? checksumProps : sourceProgress;
  const stagePct = stagePercent(stagingProgress);
  // Only the source (extract) phase carries the "Extracting & …" verb; the
  // checksum phase reads plain "Checksumming…".
  const stageLabel = stageStatusLabel("Checksumming", !sourceChecksumProgress && !!sourceProgress);
  const stageBytes = displayInfo?.size ?? displayInfo?.sourceSize;
  const notice = renderSourceNotice(role, sourceState, runtimeNotice);
  return {
    id: `patch-builder-row-${role}`,
    items: file
      ? [
          {
            card: {
              extract: {
                fileName,
                fileSize: displayInfo?.size,
                parentCompressions: displayInfo?.parentCompressions,
                timing: formatElapsedMs(displayInfo?.decompressionTimeMs),
              },
              meta: staging ? (
                <>
                  {typeof stageBytes === "number" ? (
                    <span className="fsize mono">{formatByteSize(stageBytes)}</span>
                  ) : null}
                  <StageStatus id={`${num}:stage`} label={stageLabel} percent={stagePct} />
                </>
              ) : undefined,
              onRemove: onClear,
              ...testButtonProps(
                { file, fileName, testLabel },
                staging,
                toPickedEntry(displayInfo?.parentCompressions, getDisplaySourceChecksums(sourceState)?.sha1),
              ),
              panels: {
                ...(identification ? { identification } : {}),
                identifyPending: staging,
                info: {
                  bytes: stageBytes,
                  checksums: getDisplaySourceChecksums(sourceState),
                  defaultOpen: false,
                  progress: checksumProps,
                  timing: getChecksumTimingLabel(getDisplaySourceChecksumTiming(sourceState)) || undefined,
                },
              },
              removeLabel,
              stageBar: stageBarValue(staging, stagePct),
              state: getSourceCardState(sourceState),
            },
            id: `${num}:card`,
          },
        ]
      : [],
    notice,
    num,
    title,
  };
};

export { buildCreateSourceStep, type CreateSourceStepRuntimeNotice };
