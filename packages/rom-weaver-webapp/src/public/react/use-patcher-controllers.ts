import type { ParsedWeavePatchInput } from "../../types/weave.ts";
import { type Dispatch, type SetStateAction, useMemo, useRef } from "react";
import { markPatchArchiveReplacement } from "../../lib/input/patch-archive-replacement.ts";
import { createLogger } from "../../lib/logging.ts";
import { createRomInputRow } from "./apply-session-inputs.ts";
import { isArchiveFileName } from "./file-classification.ts";
import { getTraceSourceSummaries, getTraceSourceSummary, logUiError } from "./apply-session-logging.ts";
import type { useLocalPatcherSessionState } from "./apply-session-state.ts";
import type {
  ApplyWorkflowStageSnapshot,
  LocalApplyPatchFormSessionOptions,
  StagedInputInfo,
} from "./apply-session-types.ts";
import { reorder } from "./components/ds/use-list-reorder.ts";
import { sameBinarySourceLists } from "./input-session-helpers.ts";
import type { BinarySource } from "./patcher-form.ts";
import { toError } from "./patcher-form-session-utils.ts";
import { isRomInputLoading, type PatcherSectionNoticeKey, type RomInputRowState } from "./patcher-ui-state.ts";
import { useLatestRef } from "./use-latest-ref.ts";
import { getReactBinarySourceFileName } from "./workflow-adapters.ts";

const logger = createLogger("patcher-controllers");

type SessionState = ReturnType<typeof useLocalPatcherSessionState>;
type FailurePlacement = "input" | "output" | "patch" | null;

const NOTICE_FAILURE_PLACEMENTS: Record<PatcherSectionNoticeKey, FailurePlacement> = {
  inputNotice: "input",
  outputNotice: "output",
  patchNotice: "patch",
};

interface InputUiControllerContext {
  actions: Pick<
    SessionState,
    | "setErrorMessage"
    | "setOutputErrorMessage"
    | "setPatchProgress"
    | "setPatchProgressByKey"
    | "setPatchStaging"
    | "setProgress"
    | "setRomInputs"
  > & {
    clearDismissibleErrors: () => void;
    emitSessionTrace: (message: string, details?: Record<string, unknown>) => void;
    invalidateCompletedOutputState: () => void;
    invalidatePatchStage: () => void;
    setChecksumOverrideChecked: (checked: boolean) => void;
    setFailurePlacement: Dispatch<SetStateAction<FailurePlacement>>;
    updateInputs: (nextInputs: BinarySource[]) => void;
    updatePatches: (nextPatches: BinarySource[]) => void;
  };
  state: {
    activePatches: BinarySource[];
    effectiveInputs: BinarySource[];
    failurePlacement: FailurePlacement;
    outputErrorMessage: string;
    romInputs: RomInputRowState[];
  };
}

// ROM-input + notice action handlers for the patcher UI store. Returned object is stable (handlers read
// the live context through a ref); the parent merges in the store's getState/subscribe.
const useInputUiController = (context: InputUiControllerContext) => {
  const contextRef = useLatestRef(context);
  /** The inputs that the current ones replaced, for a pick that is cancelled. */
  const replacedInputsRef = useRef<BinarySource[]>([]);
  return useMemo(
    () => ({
      clearRomInput: () => {
        const { actions, state } = contextRef.current;
        actions.emitSessionTrace("clearRomInput requested", {
          previousCount: state.effectiveInputs.length,
        });
        actions.updateInputs([]);
      },
      // Routing a dropped file is async (classify, probe, maybe extract), and updateInputs/
      // updatePatches only invalidate once it resolves. Until then the finished run's "Download"
      // button stays live, so a quick click hands back the PREVIOUS output. Retire it the moment
      // new files are accepted.
      discardCompletedOutput: () => {
        contextRef.current.actions.invalidateCompletedOutputState();
      },
      dismissNotice: (key: PatcherSectionNoticeKey) => {
        const { actions, state } = contextRef.current;
        if (key === "outputNotice" && state.outputErrorMessage) actions.setOutputErrorMessage("");
        if (NOTICE_FAILURE_PLACEMENTS[key] !== state.failurePlacement) return;
        actions.setFailurePlacement(null);
        actions.setErrorMessage("");
      },
      providePatchInputFiles: (fileList: FileList | BinarySource[] | null) => {
        const { actions, state } = contextRef.current;
        const providedPatches = Array.from(fileList || []) as BinarySource[];
        const nextPatches = providedPatches.length ? [...state.activePatches, ...providedPatches] : providedPatches;
        actions.emitSessionTrace("providePatchInputFiles requested", {
          existingCount: state.activePatches.length,
          nextCount: nextPatches.length,
          providedCount: providedPatches.length,
          providedSources: getTraceSourceSummaries(providedPatches, "Patch"),
        });
        actions.invalidatePatchStage();
        actions.setPatchProgress(null);
        actions.setPatchProgressByKey({});
        actions.setPatchStaging(false);
        actions.clearDismissibleErrors();
        actions.setProgress(null);
        actions.updatePatches(nextPatches);
      },
      provideRomInputFile: (file: BinarySource | null) => {
        const { actions, state } = contextRef.current;
        actions.emitSessionTrace("provideRomInputFile requested", {
          existingCount: state.effectiveInputs.length,
          hasFile: !!file,
          source: file ? getTraceSourceSummary(file, "Input") : undefined,
        });
        if (!file) {
          actions.updateInputs([]);
          return;
        }
        actions.updateInputs([file]);
      },
      hasRomInput: () => contextRef.current.state.effectiveInputs.length > 0,
      provideRomInputFiles: (fileList: FileList | BinarySource[] | null) => {
        const { actions, state } = contextRef.current;
        const providedInputs = Array.from(fileList || []) as BinarySource[];
        // A run patches exactly one ROM, so a new drop replaces the staged one
        // instead of adding a second input the workflow cannot apply.
        const nextInputs = providedInputs.length ? providedInputs : state.effectiveInputs;
        actions.emitSessionTrace("provideRomInputFiles requested", {
          existingCount: state.effectiveInputs.length,
          nextCount: nextInputs.length,
          providedCount: providedInputs.length,
          providedSources: getTraceSourceSummaries(providedInputs, "Input"),
        });
        // A ROM that was itself still loading never settled, so an undo goes back past it.
        if (!(sameBinarySourceLists(nextInputs, state.effectiveInputs) || state.romInputs.some(isRomInputLoading)))
          replacedInputsRef.current = state.effectiveInputs;
        actions.updateInputs(nextInputs);
      },
      undoRomInput: () => {
        const { actions, state } = contextRef.current;
        const replaced = replacedInputsRef.current;
        replacedInputsRef.current = [];
        actions.emitSessionTrace("undoRomInput requested", {
          previousCount: state.effectiveInputs.length,
          restoredCount: replaced.length,
        });
        actions.updateInputs(replaced);
      },
      removeRomInput: (id: string) => {
        const { actions, state } = contextRef.current;
        const index = state.romInputs.findIndex((entry) => entry.id === id);
        if (index === -1) return;
        actions.emitSessionTrace("removeRomInput requested", {
          id,
          index,
          previousCount: state.effectiveInputs.length,
        });
        if (state.effectiveInputs.length === 1) actions.updateInputs([]);
        else actions.updateInputs(state.effectiveInputs.filter((_input, inputIndex) => inputIndex !== index));
      },
      setChecksumOverride: (checked: boolean) => {
        contextRef.current.actions.setChecksumOverrideChecked(checked);
      },
      toggleRomInputChecksums: (id: string, open?: boolean) => {
        contextRef.current.actions.setRomInputs((current) =>
          current.map((entry) =>
            entry.id === id
              ? createRomInputRow({
                  ...entry,
                  info: { ...entry.info, checksumsExpanded: open ?? !entry.info.checksumsExpanded },
                })
              : entry,
          ),
        );
      },
    }),
    [contextRef],
  );
};

interface PatchStackControllerContext {
  actions: {
    createStageSnapshot: () => ApplyWorkflowStageSnapshot;
    getPatchKey: (source: BinarySource, sources?: BinarySource[]) => string;
    invalidatePatchDependentOutput: (reason: string, details?: Record<string, unknown>) => boolean;
    onError?: (error: Error) => void;
    setPatchInfoByKey: SessionState["setPatchInfoByKey"];
    setPatchOption?: LocalApplyPatchFormSessionOptions["setPatchOption"];
    setPatchTarget?: LocalApplyPatchFormSessionOptions["setPatchTarget"];
    setSectionErrorMessage: (placement: "input" | "output" | "patch", error: Error) => void;
    updatePatches: (nextPatches: BinarySource[]) => void;
  };
  state: {
    activePatches: BinarySource[];
  };
}

const applyPatchInfoUpdates = (
  setPatchInfoByKey: SessionState["setPatchInfoByKey"],
  getPatchKey: (source: BinarySource, sources?: BinarySource[]) => string,
  snapshot: ApplyWorkflowStageSnapshot,
  infos: Array<StagedInputInfo | null | undefined>,
) => {
  setPatchInfoByKey((current) => {
    const next = { ...current };
    for (const info of infos) {
      if (!info) continue;
      const patch = typeof info.order === "number" ? snapshot.patches[info.order] : undefined;
      const key = patch ? getPatchKey(patch, snapshot.patches) : info.id;
      if (key) next[key] = info;
    }
    return next;
  });
};

// Patch-stack action handlers (reorder, remove, per-patch option/target). Returned object is stable;
// the parent merges in the store's getState/subscribe.
const usePatchStackController = (context: PatchStackControllerContext) => {
  const contextRef = useLatestRef(context);
  /** The patch that each in-place replacement took the slot of, for a pick that is cancelled. */
  const replacedPatchesRef = useRef(new WeakMap<BinarySource, BinarySource>());
  return useMemo(
    () => ({
      removeItem: (index: number) => {
        const { actions, state } = contextRef.current;
        actions.updatePatches(state.activePatches.filter((_patch, patchIndex) => patchIndex !== index));
      },
      replaceItem: (index: number, source: BinarySource) => {
        const { actions, state } = contextRef.current;
        if (index < 0 || index >= state.activePatches.length) return;
        // Replacing from a patch archive: mark it with the replaced card's name so the selection
        // picker pre-selects the same-named leaf (the user still confirms or picks a different one).
        const replacedName = getReactBinarySourceFileName(state.activePatches[index] ?? null, "");
        const isArchive = "name" in source && typeof source.name === "string" && isArchiveFileName(source.name);
        const nextSource = isArchive ? markPatchArchiveReplacement(source, replacedName) : source;
        logger.debug("patch replace", {
          fileName: (source as File).name,
          fromArchive: isArchive,
          index,
          replacedName,
        });
        const replaced = state.activePatches[index];
        if (replaced && replaced !== nextSource) replacedPatchesRef.current.set(nextSource, replaced);
        actions.updatePatches(
          state.activePatches.map((patch, patchIndex) => (patchIndex === index ? nextSource : patch)),
        );
      },
      undoItem: (index: number) => {
        const { actions, state } = contextRef.current;
        const added = state.activePatches[index];
        if (!added) return;
        const replaced = replacedPatchesRef.current.get(added);
        replacedPatchesRef.current.delete(added);
        actions.updatePatches(
          state.activePatches.flatMap((patch, patchIndex) => {
            if (patchIndex !== index) return [patch];
            return replaced ? [replaced] : [];
          }),
        );
      },
      reorder: (from: number, to: number) => {
        const { actions, state } = contextRef.current;
        const count = state.activePatches.length;
        if (from === to || from < 0 || from >= count || to < 0 || to >= count) return;
        logger.debug("patch reorder", { count, from, to });
        actions.updatePatches(reorder(state.activePatches, from, to));
      },
      setPatchOption: async (
        index: number,
        option: {
          id?: string;
          input?: ParsedWeavePatchInput;
          target?: ParsedWeavePatchInput;
          inputChecks?: string;
          outputChecks?: string;
          basis?: "base" | "previous";
          validateInputChecksum?: string;
          validateOutputChecksum?: string;
          header?: "keep" | "strip";
          n64ByteOrder?: "keep" | "big-endian" | "little-endian" | "byte-swapped";
          revalidate?: boolean;
        },
      ) => {
        const { actions } = contextRef.current;
        if (!actions.setPatchOption) return;
        try {
          actions.invalidatePatchDependentOutput("patch option changed", { index });
          const snapshot = actions.createStageSnapshot();
          const infos = await actions.setPatchOption(snapshot, index, option);
          applyPatchInfoUpdates(actions.setPatchInfoByKey, actions.getPatchKey, snapshot, infos);
        } catch (error) {
          const normalizedError = toError(error);
          logUiError("Patch option update failed", normalizedError);
          actions.setSectionErrorMessage("patch", normalizedError);
          actions.onError?.(normalizedError);
        }
      },
      setPatchTarget: async (index: number, targetInputId: string) => {
        const { actions } = contextRef.current;
        if (!actions.setPatchTarget) return;
        try {
          actions.invalidatePatchDependentOutput("patch target changed", { index });
          const snapshot = actions.createStageSnapshot();
          const infos = await actions.setPatchTarget(snapshot, index, targetInputId);
          applyPatchInfoUpdates(actions.setPatchInfoByKey, actions.getPatchKey, snapshot, infos);
        } catch (error) {
          const normalizedError = toError(error);
          logUiError("Patch target selection failed", normalizedError);
          actions.setSectionErrorMessage("patch", normalizedError);
          actions.onError?.(normalizedError);
        }
      },
    }),
    [contextRef],
  );
};

export { useInputUiController, usePatchStackController };
