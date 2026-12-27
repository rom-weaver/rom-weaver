import type { TrimMode } from "../../lib/trim/trim-output-name.ts";
import type { TrimWorkflowSourceState } from "../../types/trim-workflow.ts";
import { describeAgentSource } from "../../webapp/agent/workflow-registry.ts";
import type { BinarySource } from "./patcher-form.ts";
import type { CompletedTrimOutput } from "./trim-output-action.tsx";
import type { WorkflowFormProgressState } from "./workflow-run-hooks.ts";

/** What the Trim form tells an agent about itself, and the actions it offers one. */

const describeTrimState = ({
  busy,
  completedOutput,
  errorCode,
  message,
  options,
  progress,
  queued,
  source,
  sourceState,
  staging,
  warningOpen,
}: {
  busy: boolean;
  completedOutput: CompletedTrimOutput | null;
  errorCode: string;
  message: string;
  options: { mode: TrimMode; outputFormat: string; outputName: string; restoreAvailable: boolean };
  progress: WorkflowFormProgressState | null;
  queued: boolean;
  source: BinarySource | null;
  sourceState: TrimWorkflowSourceState | null;
  staging: boolean;
  warningOpen: boolean;
}) => ({
  source: describeAgentSource(source),
  sourceState: sourceState
    ? {
        checksums: sourceState.checksums,
        fileName: sourceState.fileName,
        identification: sourceState.identification,
        parentCompressions: sourceState.parentCompressions,
        romProbe: sourceState.romProbe,
        size: sourceState.size,
        status: sourceState.status,
      }
    : null,
  busy,
  staging,
  queued,
  warningOpen,
  error: message || null,
  errorCode: errorCode || null,
  progress: progress
    ? {
        label: progress.label,
        percent: progress.percent,
        role: progress.role,
        stage: progress.stage,
        timingText: progress.timingText,
        throughputText: progress.throughputText,
      }
    : null,
  options,
  output: completedOutput
    ? {
        fileName: completedOutput.fileName,
        inputSize: completedOutput.inputSize,
        rawSize: completedOutput.rawSize,
        size: completedOutput.size,
      }
    : null,
});

const createTrimAgentActions = ({
  actionDisabled,
  busy,
  cancelRun,
  cancelSourceStaging,
  dismissWarning,
  download,
  hasOutput,
  mode,
  queued,
  restoreAvailable,
  run,
  sourceStaging,
  updateMode,
  warningOpen,
}: {
  actionDisabled: boolean;
  busy: boolean;
  cancelRun: () => void;
  cancelSourceStaging: () => void;
  dismissWarning: () => void;
  download: () => void;
  hasOutput: boolean;
  mode: TrimMode;
  queued: boolean;
  restoreAvailable: boolean;
  run: () => void;
  sourceStaging: boolean;
  updateMode: (mode: TrimMode) => void;
  warningOpen: boolean;
}) => ({
  restoreMode: {
    description: "Restore the staged ROM's removed padding instead of trimming it.",
    enabled: restoreAvailable && !busy && mode !== "restore",
    execute: () => updateMode("restore"),
  },
  trimMode: {
    description: "Trim the staged ROM's padding instead of restoring it.",
    enabled: restoreAvailable && !busy && mode !== "trim",
    execute: () => updateMode("trim"),
  },
  run: {
    description:
      "Start the trim or restore run (queued while the ROM is staging) and show its warning dialog, which never affects the run, or cancel the active run.",
    enabled: !(hasOutput || actionDisabled),
    execute: run,
  },
  dismissWarning: {
    description: "Close the trim or restore warning dialog. The run is unaffected.",
    enabled: warningOpen,
    execute: dismissWarning,
  },
  download: {
    description: "Download the completed trimmed or restored ROM.",
    enabled: hasOutput && !busy,
    execute: download,
  },
  cancel: {
    description: "Cancel ROM staging, a queued run, or the active run.",
    enabled: sourceStaging || queued || busy,
    execute: sourceStaging ? cancelSourceStaging : cancelRun,
  },
});

export { createTrimAgentActions, describeTrimState };
