import { Download, Scissors, Undo2 } from "lucide-react";
import type { TrimMode } from "../../lib/trim/trim-output-name.ts";
import type { BrowserSaveDestination } from "../../platform/browser/browser-api.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import type { FileProgressProps } from "./components/ds/feedback.tsx";
import { InfoPopover } from "./components/ds/layout.tsx";
import { getOutputRunProgress, OutputRunAction } from "./components/ds/workflow-output-step.tsx";
import { getSourceExtension } from "./trim-output-plan.ts";

/** The Trim output step's run button, with its download summary, and the options help beside it. */

type CompletedTrimOutput = {
  fileName: string;
  getBlob?: () => Promise<Blob>;
  inputSize?: number;
  rawSize?: number;
  /** A save has started, so the file is in the downloads where the browser allows it. */
  saveStarted?: boolean;
  saveAs: (destination?: BrowserSaveDestination) => Promise<unknown>;
  size?: number;
};

const getRunIcon = ({ busy, completed, mode }: { busy: boolean; completed: boolean; mode: TrimMode }) => {
  if (completed) return <Download aria-hidden="true" />;
  if (busy) return undefined;
  return mode === "restore" ? <Undo2 aria-hidden="true" /> : <Scissors aria-hidden="true" />;
};

const TrimOutputAction = ({
  busy,
  completedOutput,
  disabled,
  mode,
  onCancelProgress,
  onDownload,
  onRun,
  progressProps,
  progressStage,
  queued,
  sourceInputSize,
  waitingProgressProps,
}: {
  busy: boolean;
  completedOutput: CompletedTrimOutput | null;
  disabled: boolean;
  mode: TrimMode;
  onCancelProgress: () => void;
  onDownload: () => void;
  onRun: () => void;
  progressProps: FileProgressProps | null;
  progressStage?: string;
  queued: boolean;
  sourceInputSize?: number;
  waitingProgressProps: FileProgressProps | null;
}) => (
  <OutputRunAction
    disabled={disabled}
    download={
      completedOutput
        ? getCompletedDownloadMeta({
            fileName: completedOutput.fileName,
            inputSize: completedOutput.inputSize ?? sourceInputSize,
            mode,
            rawSize: completedOutput.rawSize,
            size: completedOutput.size,
          })
        : undefined
    }
    finished={
      completedOutput ? { fileName: completedOutput.fileName, saveStarted: completedOutput.saveStarted } : undefined
    }
    icon={getRunIcon({ busy, completed: !!completedOutput, mode })}
    id="trim-builder-button-run"
    onClick={completedOutput ? onDownload : onRun}
    progress={getOutputRunProgress({
      busy,
      cancelLabel: `Cancel ${mode === "restore" ? "restore" : "trim"}`,
      isReadingInput: progressStage === "input",
      onCancel: onCancelProgress,
      progressProps,
      queued,
      queuedCancelLabel: `Cancel queued ${mode === "restore" ? "restore" : "trim"}`,
      waitingProgressProps,
    })}
  >
    {mode === "restore" ? "Restore & download" : "Trim & download"}
  </OutputRunAction>
);

const TrimOutputInfo = ({ restoreAvailable }: { restoreAvailable: boolean }) => (
  <InfoPopover title="Output options">
    <strong>Output</strong>
    <ul>
      <li>Set the filename without an extension - the format selector controls it.</li>
      {restoreAvailable ? (
        <>
          <li>Trim removes trailing padding. Restore padding pads a trimmed ROM back to its full size.</li>
          <li>
            Trim appends a 12-byte revert marker that records the removed padding, so Restore padding can bring back the
            original byte for byte.
          </li>
          <li>
            Restore padding is selected for ROMs that are already trimmed. Only a ROM trimmed with a revert marker comes
            back byte for byte; other padding is rebuilt as 0xFF up to a power-of-two size.
          </li>
        </>
      ) : (
        <>
          <li>
            Trimming removes unused space from the image. An Xbox XISO can't be restored afterwards, so keep the
            original.
          </li>
          <li>Choose the raw extension to keep the trimmed bytes, or zip/7z to compress them.</li>
        </>
      )}
    </ul>
  </InfoPopover>
);

const getFiniteSize = (size?: number | null) => (typeof size === "number" && Number.isFinite(size) ? size : undefined);

const getCompletedDownloadMeta = ({
  fileName,
  inputSize,
  mode,
  rawSize,
  size,
}: {
  fileName: string;
  inputSize?: number | null;
  mode: TrimMode;
  rawSize?: number | null;
  size?: number | null;
}) => {
  const outputSize = getFiniteSize(size);
  const sourceSize = getFiniteSize(inputSize);
  const trimmedSize = getFiniteSize(rawSize) ?? outputSize;
  const rawSavedSize =
    typeof sourceSize === "number" && typeof trimmedSize === "number" ? Math.max(0, sourceSize - trimmedSize) : 0;
  const compressedSavedSize =
    typeof outputSize === "number" && typeof trimmedSize === "number" ? Math.max(0, trimmedSize - outputSize) : 0;
  const savedSize = [
    rawSavedSize > 0 ? `${formatByteSize(rawSavedSize)} raw` : "",
    compressedSavedSize > 0 ? `${formatByteSize(compressedSavedSize)} compressed` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const unchanged = typeof sourceSize === "number" && sourceSize === trimmedSize && compressedSavedSize === 0;
  let verb = unchanged ? "Already trimmed" : "Trimmed";
  if (mode === "restore") verb = unchanged ? "Already padded" : "Restored";
  return {
    format: `${verb} .${getSourceExtension(fileName)}`,
    savedSize: savedSize || undefined,
    size: typeof outputSize === "number" ? formatByteSize(outputSize) : undefined,
  };
};

export { type CompletedTrimOutput, TrimOutputAction, TrimOutputInfo };
