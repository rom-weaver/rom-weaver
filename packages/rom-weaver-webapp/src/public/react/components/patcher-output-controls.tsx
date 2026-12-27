import { Download, Stamp, TriangleAlert } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useUiLocalizer } from "../settings-context.tsx";
import { RunButton } from "../components/ds/feedback.tsx";
import { formatDownloadSizeText, type PatcherOutputState } from "../patcher-presentation.ts";
import { ProgressActionButton } from "./progress-action-button.tsx";

const BLOCKED_REASON_ID = "rom-weaver-apply-blocked-reason";
/** A format label may list several extensions (".bin/.cue"); each loses its leading dot. */
const LEADING_EXTENSION_DOT = /(^|\/)\./g;

type OutputController = {
  subscribe: (listener: () => void) => () => void;
  getState: () => PatcherOutputState;
  cancelPrimaryAction?: () => void;
  setDisplayFileName: (value: string) => void;
  setOutputCompression: (value: string) => void;
  runPrimaryAction: () => void;
};

/** The primary action once an output is ready: download it, or download another copy. */
const DownloadOutputButton = ({
  controller,
  fileName,
  state,
  totalTime,
}: {
  controller: OutputController;
  fileName: string;
  state: PatcherOutputState;
  totalTime?: string;
}) => {
  const localizer = useUiLocalizer();
  // The button shows the output FORMAT (the loom dl-kind), not the filename -
  // the name already fills the output field above; the full name stays on
  // the accessible label.
  const extension = (fileName.match(/\.([^.]+)$/)?.[1] || "").toLowerCase();
  const summary = state.downloadSummary;
  const kind = summary?.format || extension || localizer.message("ui.common.file");
  const sizeText = formatDownloadSizeText(summary);
  // Apply & download already saved the file once (or a later tap did), so the button says it
  // downloads another copy rather than looking like the first download.
  const saved = !!state.pendingDownloadSaved;
  return (
    <RunButton
      ariaLabel={localizer.message(saved ? "ui.output.downloadFileAgain" : "ui.output.downloadFile", {
        name: fileName,
      })}
      disabled={state.applyButton.disabled}
      download={
        saved
          ? {
              action: localizer.message("ui.output.downloadFormatAgain", {
                format: kind.replace(LEADING_EXTENSION_DOT, "$1"),
              }),
              total: summary?.size,
            }
          : {
              format: localizer.message("ui.output.patchedFormat", { format: kind }),
              size: sizeText,
              total: totalTime,
            }
      }
      icon={<Download aria-hidden="true" />}
      id="rom-weaver-button-apply"
      onClick={() => controller.runPrimaryAction()}
    />
  );
};

const getBlockedMessageId = ({ applyButton }: PatcherOutputState) => {
  if (applyButton.blockedByDcpPatch) return "ui.output.applyBlockedDcpPatch";
  return applyButton.blockedByDamagedPatch ? "ui.output.applyBlockedDamagedPatch" : "ui.output.applyBlocked";
};

/** The apply form's primary action: download button when an output is ready, run/progress otherwise. */
function PatcherPrimaryAction({
  blockedReason,
  controller,
  disableRun,
  disableReason,
  showCompletedDownload = true,
  totalTime,
}: {
  /** Replaces the failed-check wording while another part of the form explains the failure. */
  blockedReason?: string;
  controller: OutputController;
  /** Extra gate (e.g. every staged patch toggled off). */
  disableRun?: boolean;
  /** Why `disableRun` applies, shown instead of the checksum-override reason. */
  disableReason?: string;
  /** Keep the completed output's Download action visible. */
  showCompletedDownload?: boolean;
  /** Total wall time for the finished run (download button right edge). */
  totalTime?: string;
}) {
  const localizer = useUiLocalizer();
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  if (state.pendingDownloadFileName && !state.applyButton.progress && !state.applyButton.loading) {
    if (!showCompletedDownload) return null;
    return (
      <DownloadOutputButton
        controller={controller}
        fileName={state.pendingDownloadFileName}
        state={state}
        totalTime={totalTime}
      />
    );
  }

  // A natively disabled button is not focusable, so its own reason replaces the
  // checksum-override one (which would point at a checkbox that cannot unblock it).
  const runDisabled = state.applyButton.disabled || !!disableRun;
  const blocked = state.applyButton.blocked && !state.applyButton.loading && !runDisabled;
  const disabledReason = disableRun && !state.applyButton.loading && !state.applyButton.disabled ? disableReason : "";
  const reason = blocked ? blockedReason || localizer.message(getBlockedMessageId(state)) : disabledReason;
  return (
    <>
      <ProgressActionButton
        ariaDisabled={blocked}
        cancelLabel={localizer.message("ui.output.cancelApply")}
        describedBy={reason ? BLOCKED_REASON_ID : undefined}
        disabled={runDisabled}
        icon={<Stamp aria-hidden="true" />}
        id="rom-weaver-button-apply"
        label={
          state.pendingDownloadFileName
            ? localizer.message("ui.output.downloadFile", { name: state.pendingDownloadFileName })
            : localizer.message("ui.output.applyDownload")
        }
        loading={state.applyButton.loading}
        onCancel={controller.cancelPrimaryAction}
        onClick={() => controller.runPrimaryAction()}
        progress={state.applyButton.progress}
        progressId="rom-weaver-progress-apply"
      />
      {reason ? (
        <p className="patch-off-note apply-blocked-reason" id={BLOCKED_REASON_ID}>
          <TriangleAlert aria-hidden="true" />
          <span>{reason}</span>
        </p>
      ) : null}
    </>
  );
}

export { PatcherPrimaryAction };
