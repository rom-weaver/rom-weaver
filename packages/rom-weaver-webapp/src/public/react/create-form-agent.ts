import { describeAgentSource } from "../../webapp/agent/workflow-registry.ts";
import type { CompletedCreateOutput, CreateDisplaySourceState } from "./create-patch-output-model.ts";
import type { BinarySource } from "./patcher-form.ts";
import type { CreatePatchFormSettings } from "./public-types.ts";
import type { WorkflowFormProgressState } from "./workflow-run-hooks.ts";

/** What the Create form tells an agent about itself, and the actions it offers one. */

const describeCreateState = ({
  busy,
  completedOutput,
  confirmationOpen,
  errorCode,
  executionOutputName,
  message,
  modified,
  modifiedState,
  options,
  original,
  originalState,
  progress,
  queued,
  ready,
  settings,
  staging,
}: {
  busy: boolean;
  completedOutput: CompletedCreateOutput | null;
  confirmationOpen: boolean;
  errorCode: string;
  executionOutputName: string;
  message: string;
  modified: BinarySource | null;
  modifiedState: CreateDisplaySourceState | null;
  options: { compression: string; outputName: string; patchType: string };
  original: BinarySource | null;
  originalState: CreateDisplaySourceState | null;
  progress: WorkflowFormProgressState | null;
  queued: boolean;
  ready: boolean;
  settings: CreatePatchFormSettings;
  staging: boolean;
}) => ({
  sources: {
    original: describeAgentSource(original),
    modified: describeAgentSource(modified),
  },
  sourceState: {
    original: originalState,
    modified: modifiedState,
  },
  settings,
  options,
  ready,
  staging,
  queued,
  busy,
  error: message || null,
  errorCode: errorCode || null,
  progress,
  output: completedOutput
    ? {
        compression: completedOutput.compression,
        fileName: completedOutput.fileName,
        patchType: completedOutput.patchType,
        rawSize: completedOutput.rawSize,
        size: completedOutput.size,
      }
    : { fileName: executionOutputName, ready },
  confirmationOpen,
});

const createCreateAgentActions = ({
  actionDisabled,
  busy,
  cancelRun,
  cancelSourceStaging,
  hasOutput,
  queued,
  run,
  stagingRole,
}: {
  actionDisabled: boolean;
  busy: boolean;
  cancelRun: () => void;
  cancelSourceStaging: (role: "modified" | "original") => void;
  hasOutput: boolean;
  queued: boolean;
  run: () => Promise<void>;
  stagingRole: "modified" | "original" | null;
}) => {
  const createEnabled = !(actionDisabled || hasOutput);
  const downloadEnabled = !actionDisabled && hasOutput;
  const cancelEnabled = busy || queued;
  return {
    create: {
      description: "Create and download a patch from the staged sources.",
      enabled: createEnabled,
      execute: () => (createEnabled ? run() : undefined),
    },
    download: {
      description: "Download the completed patch again.",
      enabled: downloadEnabled,
      execute: () => (downloadEnabled ? run() : undefined),
    },
    cancel: {
      description: "Cancel the active or queued patch creation.",
      enabled: cancelEnabled,
      execute: () => {
        if (cancelEnabled) cancelRun();
      },
    },
    cancelOriginalStaging: {
      description: "Cancel original ROM staging and clear that source.",
      enabled: stagingRole === "original",
      execute: () => {
        if (stagingRole === "original") cancelSourceStaging("original");
      },
    },
    cancelModifiedStaging: {
      description: "Cancel modified ROM staging and clear that source.",
      enabled: stagingRole === "modified",
      execute: () => {
        if (stagingRole === "modified") cancelSourceStaging("modified");
      },
    },
  };
};

export { createCreateAgentActions, describeCreateState };
