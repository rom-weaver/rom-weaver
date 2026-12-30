import type { WeaveApplySession } from "../../lib/weave/weave-session-model.ts";
import type { BrowserApplyResult } from "../../platform/browser/browser-api.ts";
import { type AgentWorkflow, describeAgentSource } from "../../webapp/agent/workflow-registry.ts";
import type { BinarySource, PatcherOutputController, PatcherStackController } from "./patcher-form.ts";
import type { PatcherUiState } from "./patcher-ui-state.ts";
import { isApplyButtonActionable } from "./patcher-view-models.ts";
import type { PatchInputBasis } from "./patch-input-basis.ts";
import type { toApplyWorkflowSettings } from "./settings-context.tsx";
import type { useApplyWeaveChainStatus } from "./use-apply-weave-chain-status.ts";
import type { useApplyWeaveExport } from "./use-apply-weave-export.ts";
import type { useCombinedPatch } from "./use-combined-patch.tsx";
import type { WeavePatchMeta } from "./use-weave-apply-session.ts";

/** What the apply form tells an agent, and what it lets an agent do. */

type OutputState = ReturnType<PatcherOutputController["getState"]>;
type StackState = ReturnType<PatcherStackController["getState"]>;
type WeaveExport = ReturnType<typeof useApplyWeaveExport>["weaveExport"];
type ChainStatus = ReturnType<typeof useApplyWeaveChainStatus>;

type AgentStateInput = {
  activeWeaveSession: WeaveApplySession | null;
  anyJobBusy: boolean;
  applyReady: boolean;
  cheatConflictMessage: string;
  cheatNames: string[];
  cheatsOn: boolean;
  completedCheats: BrowserApplyResult["cheats"];
  getPatchIds: () => string[];
  isPatchEnabled: (index: number) => boolean;
  mode: string;
  outputState: OutputState;
  patchInputBasis: PatchInputBasis;
  patches: BinarySource[];
  settings: ReturnType<typeof toApplyWorkflowSettings>;
  sources: BinarySource[];
  stackState: StackState;
  uiState: PatcherUiState;
  weaveChainStatus: ChainStatus["weaveChainStatus"];
  weaveExport: WeaveExport;
  weaveMetaById: ReadonlyMap<string, WeavePatchMeta>;
  weaveSessionMatches: ChainStatus["weaveSessionMatches"];
};

const isBenchStaging = (uiState: PatcherUiState, stackState: StackState): boolean =>
  uiState.patchInput.loading ||
  uiState.romInputs.some((input) => input.loading) ||
  stackState.items.some((item) => !!item.progress);

const findShownError = (uiState: PatcherUiState, weaveExport: WeaveExport): string | null =>
  [uiState.inputNotice, uiState.patchNotice, uiState.outputNotice].find(
    (notice) => notice.visible && notice.level !== "warning",
  )?.message ||
  weaveExport.error ||
  null;

const describeWeave = ({
  activeWeaveSession,
  getPatchIds,
  weaveChainStatus,
  weaveExport,
  weaveMetaById,
  weaveSessionMatches,
}: AgentStateInput) => ({
  session: activeWeaveSession
    ? {
        key: activeWeaveSession.key,
        name: activeWeaveSession.name,
        patchCount: activeWeaveSession.entries.length,
      }
    : null,
  metadata: getPatchIds().map((id) => ({ id, ...weaveMetaById.get(id) })),
  chainStatus: weaveChainStatus,
  sessionMatches: weaveSessionMatches,
  export: {
    weaveRom: weaveExport.weaveRom,
    busy: weaveExport.busy,
    downloadable: weaveExport.downloadable,
    error: weaveExport.error || weaveExport.blockedReason || null,
    format: weaveExport.format,
    progress: weaveExport.progress,
    ready: weaveExport.ready,
  },
});

const describeAgentState = (state: AgentStateInput) => {
  const { outputState, stackState, uiState, weaveExport } = state;
  return {
    mode: state.mode,
    sources: state.sources.map(describeAgentSource),
    patches: state.patches.map((source, index) => ({
      ...describeAgentSource(source),
      enabled: state.isPatchEnabled(index),
      item: stackState.items[index] || null,
    })),
    settings: state.settings,
    options: { patchInputBasis: state.patchInputBasis },
    ready: state.applyReady,
    staging: isBenchStaging(uiState, stackState),
    busy: state.anyJobBusy,
    error: findShownError(uiState, weaveExport),
    progress: outputState.applyButton.progress || weaveExport.progress,
    output: {
      downloadable: !!outputState.pendingDownloadFileName,
      name: outputState.resolvedOutputName,
      requestedName: outputState.displayFileName,
      compression: outputState.compressionFormat,
      ready: isApplyButtonActionable(outputState.applyButton),
    },
    cheats: {
      enabled: state.cheatsOn,
      names: state.cheatNames,
      conflict: state.cheatConflictMessage || null,
      outputReady: !!state.completedCheats,
    },
    weave: describeWeave(state),
  };
};

const createAgentActions = ({
  anyJobBusy,
  combinedPatch,
  createEnabled,
  outputController,
  outputState,
  selectionEnabled,
  weaveExport,
}: {
  anyJobBusy: boolean;
  combinedPatch: ReturnType<typeof useCombinedPatch>;
  createEnabled: boolean;
  outputController: PatcherOutputController;
  outputState: OutputState;
  /** True when the bench has no patch or cheat, or holds one that is on. */
  selectionEnabled: boolean;
  weaveExport: WeaveExport;
}): AgentWorkflow["actions"] => {
  const { applyButton, pendingDownloadFileName } = outputState;
  const applyEnabled =
    selectionEnabled && isApplyButtonActionable(applyButton) && !applyButton.loading && !pendingDownloadFileName;
  const downloadEnabled = !(applyButton.disabled || applyButton.loading) && !!pendingDownloadFileName;
  const exportEnabled = weaveExport.ready && !anyJobBusy;
  return {
    createPatch: {
      description: "Create and download a combined patch from the enabled patches and cheats.",
      enabled: createEnabled,
      execute: () => (createEnabled ? combinedPatch.run() : undefined),
    },
    apply: {
      description: "Apply the staged patch stack and download the output.",
      enabled: applyEnabled,
      execute: () => (applyEnabled ? outputController.runPrimaryAction() : undefined),
    },
    download: {
      description: "Download the completed patched output.",
      enabled: downloadEnabled,
      execute: () => (downloadEnabled ? outputController.runPrimaryAction() : undefined),
    },
    cancel: {
      description: "Cancel the active output operation.",
      enabled: anyJobBusy,
      execute: () => {
        if (combinedPatch.busy) return combinedPatch.cancel();
        if (weaveExport.busy) return weaveExport.cancelExport();
        if (applyButton.loading) return outputController.cancelPrimaryAction?.();
        return undefined;
      },
    },
    exportWeave: {
      description: "Create or download a weave from the staged ROM and patches.",
      enabled: exportEnabled,
      execute: () => (exportEnabled ? weaveExport.runExport() : undefined),
    },
  };
};

export { createAgentActions, describeAgentState };
