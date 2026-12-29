import type { MutableRefObject } from "react";
import type { ApplyWorkflow } from "../../platform/browser/browser-api.ts";
import { getErrorCode } from "../../presentation/errors.ts";
import {
  type ApplyWorkflowPrepareHandlers,
  type ApplyWorkflowSessionInput,
  type ApplyWorkflowSyncState,
  createWorkflowPreparationSettingsKey,
  createWorkflowSettingsKey,
  type createBaseApplyWorkflowSettings,
  emitApplyWorkflowTrace,
  isReactBinarySource,
  type PreparedApplyWorkflow,
} from "./apply-workflow-staging-model.ts";
import { getBinarySourceListStableIds, sameBinarySourceLists } from "./input-session-helpers.ts";
import type { BinarySource } from "./patcher-form.ts";
import { createWorkflowFormError } from "./workflow-adapters.ts";

/** The steps of one pass that stages a session's ROM and patches in its workflow. */

type BaseSettings = ReturnType<typeof createBaseApplyWorkflowSettings>;

/** A change that rules out keeping any patch that the workflow already staged. */
const invalidatesStagedPatches = ({
  forcePatchWorkflowRefresh,
  inputsChanged,
  preparationSettingsChanged,
}: {
  forcePatchWorkflowRefresh: boolean;
  inputsChanged: boolean;
  preparationSettingsChanged: boolean;
}) => forcePatchWorkflowRefresh || preparationSettingsChanged || inputsChanged;

const getSinglePatchReplaceIndex = ({
  forcePatchWorkflowRefresh,
  inputsChanged,
  patchesAppended,
  patchesChanged,
  preparationSettingsChanged,
  previousPatches,
  snapshotPatches,
}: {
  forcePatchWorkflowRefresh: boolean;
  inputsChanged: boolean;
  patchesAppended: boolean;
  patchesChanged: boolean;
  preparationSettingsChanged: boolean;
  previousPatches: BinarySource[];
  snapshotPatches: BinarySource[];
}) => {
  if (!patchesChanged || patchesAppended) return -1;
  if (invalidatesStagedPatches({ forcePatchWorkflowRefresh, inputsChanged, preparationSettingsChanged })) return -1;
  if (!snapshotPatches.length || snapshotPatches.length !== previousPatches.length) return -1;
  const previousIds = getBinarySourceListStableIds(previousPatches);
  const nextIds = getBinarySourceListStableIds(snapshotPatches);
  let replaceIndex = -1;
  for (let index = 0; index < nextIds.length; index += 1) {
    if (previousIds[index] === nextIds[index]) continue;
    if (replaceIndex !== -1) return -1;
    replaceIndex = index;
  }
  return replaceIndex;
};

const arePatchesAppended = ({
  forcePatchWorkflowRefresh,
  inputsChanged,
  patchesChanged,
  preparationSettingsChanged,
  previousPatches,
  snapshotPatches,
}: {
  forcePatchWorkflowRefresh: boolean;
  inputsChanged: boolean;
  patchesChanged: boolean;
  preparationSettingsChanged: boolean;
  previousPatches: BinarySource[];
  snapshotPatches: BinarySource[];
}) =>
  patchesChanged &&
  !invalidatesStagedPatches({ forcePatchWorkflowRefresh, inputsChanged, preparationSettingsChanged }) &&
  snapshotPatches.length > previousPatches.length &&
  sameBinarySourceLists(previousPatches, snapshotPatches.slice(0, previousPatches.length));

const setWorkflowSettingsIfChanged = async ({
  baseSettings,
  changed,
  snapshot,
  workflow,
}: {
  baseSettings: ReturnType<typeof createBaseApplyWorkflowSettings>;
  changed: boolean;
  snapshot: ApplyWorkflowSessionInput;
  workflow: ApplyWorkflow;
}) => {
  if (!changed) return;
  emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow setSettings start");
  await workflow.setSettings(baseSettings);
  emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow setSettings finish");
};

/** Compares what a pass has to stage with what the last pass left in the workflow. */
const diffWorkflowSync = ({
  baseSettings,
  forceInputWorkflowRefresh,
  forcePatchWorkflowRefresh,
  previousSync,
  snapshot,
  snapshotPatches,
  workflow,
}: {
  baseSettings: BaseSettings;
  forceInputWorkflowRefresh: boolean;
  forcePatchWorkflowRefresh: boolean;
  previousSync: ApplyWorkflowSyncState;
  snapshot: ApplyWorkflowSessionInput;
  snapshotPatches: BinarySource[];
  workflow: ApplyWorkflow;
}) => {
  const executionSettingsKey = createWorkflowSettingsKey(baseSettings);
  const preparationSettingsKey = createWorkflowPreparationSettingsKey(baseSettings);
  const executionSettingsChanged = previousSync.executionSettingsKey !== executionSettingsKey;
  const preparationSettingsChanged = previousSync.preparationSettingsKey !== preparationSettingsKey;
  const inputsChanged =
    forceInputWorkflowRefresh ||
    preparationSettingsChanged ||
    !sameBinarySourceLists(previousSync.inputs, snapshot.inputs);
  const workflowPatchSources = workflow.getPatchSources().filter(isReactBinarySource);
  const workflowPatchesChanged = !sameBinarySourceLists(workflowPatchSources, previousSync.patches);
  const patchesChanged =
    forcePatchWorkflowRefresh ||
    preparationSettingsChanged ||
    !sameBinarySourceLists(previousSync.patches, snapshotPatches) ||
    workflowPatchesChanged;
  // Appending patches keeps the existing prefix staged in the workflow (and OPFS).
  // Only the new tail needs addPatch, so skip the clear-and-re-add of everything.
  const previousPatches = previousSync.patches;
  const patchesAppended = arePatchesAppended({
    forcePatchWorkflowRefresh,
    inputsChanged,
    patchesChanged,
    preparationSettingsChanged,
    previousPatches,
    snapshotPatches,
  });
  // A single in-place replacement (same length, exactly one slot swapped, every other patch
  // identical): the untouched patches keep their staged state + cached verdicts, so only the
  // swapped slot re-stages and re-validates. An append is handled above; a multi-slot or
  // length change falls back to clear-and-re-add.
  const singleReplaceIndex = getSinglePatchReplaceIndex({
    forcePatchWorkflowRefresh,
    inputsChanged,
    patchesAppended,
    patchesChanged,
    preparationSettingsChanged,
    previousPatches,
    snapshotPatches,
  });
  emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow diff", {
    executionSettingsChanged,
    inputsChanged,
    patchesAppended,
    patchesChanged,
    preparationSettingsChanged,
    singleReplaceIndex,
    workflowPatchCount: workflowPatchSources.length,
    workflowPatchesChanged,
  });
  return {
    executionSettingsChanged,
    executionSettingsKey,
    inputsChanged,
    patchesAppended,
    patchesChanged,
    /** Every patch is cleared and added again. */
    patchesRebuilt: patchesChanged && !patchesAppended && singleReplaceIndex < 0,
    preparationSettingsKey,
    previousPatches,
    singleReplaceIndex,
    snapshotPatches,
  };
};

type WorkflowSyncDiff = ReturnType<typeof diffWorkflowSync>;

type InputStaging = {
  /**
   * The ROMs the workflow holds after this pass. A replaced ROM is not staged, or its staging is
   * cancelled; its patches still are, because an unchanged patch is not staged again.
   */
  inputs: BinarySource[];
  /** Null when this pass leaves the workflow's ROMs alone. */
  promise: Promise<void> | null;
};

/**
 * Start the input operation but DON'T await it yet. addPatch fires its archive extraction
 * eagerly (outside the controller's mutation queue), so leaving setInput un-awaited lets the
 * ROM-archive extraction and the patch-archive extraction run at the same time instead of one
 * after the other. setInput MUST still be *called* before the patches, so its mutation body is
 * enqueued first and every patch's readiness still evaluates against a fully staged input.
 */
const startInputStaging = ({
  appendSidecarPatches,
  handlers,
  inputsChanged,
  isInputSuperseded,
  previousInputs,
  queuedInputsChangeRef,
  snapshot,
  workflow,
}: {
  appendSidecarPatches: boolean;
  handlers: ApplyWorkflowPrepareHandlers;
  inputsChanged: boolean;
  isInputSuperseded: (snapshot: ApplyWorkflowSessionInput) => boolean;
  previousInputs: BinarySource[];
  queuedInputsChangeRef: MutableRefObject<number>;
  snapshot: ApplyWorkflowSessionInput;
  workflow: ApplyWorkflow;
}): InputStaging => {
  if (!inputsChanged) {
    emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow input skipped", {
      reason: "unchanged",
    });
    return { inputs: snapshot.inputs, promise: null };
  }
  if (!snapshot.inputs.length) {
    emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow clearInput start");
    const promise = workflow.clearInput().then(() => {
      emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow clearInput finish");
    });
    return { inputs: snapshot.inputs, promise };
  }
  if (isInputSuperseded(snapshot)) {
    emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow input skipped", { reason: "superseded" });
    return { inputs: previousInputs, promise: null };
  }
  emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow setInput start", {
    inputCount: snapshot.inputs.length,
  });
  const queuedInputsChange = queuedInputsChangeRef.current;
  const staging: InputStaging = { inputs: snapshot.inputs, promise: null };
  staging.promise = workflow
    // Surface the ROM row's done state (clear "checksumming" + populate checksums) the moment
    // the input is checksummed, before the patch (re)validation inside setInput runs - that
    // validation is a patch concern and reports only on the patch row.
    .setInput(snapshot.inputs, {
      appendSidecarPatches,
      onPrepared: (state) => {
        handlers.onInputPrepared?.(state);
        emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow input prepared", { input: state });
      },
      onIdentified: (state) => handlers.onInputState?.(state),
      onFinalized: (state) => {
        handlers.onInputState?.(state);
        if (state?.checksums) handlers.onChecksumReady?.(state);
        emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow input finalized", { input: state });
      },
    })
    .then(() => {
      emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow setInput finish", {
        input: workflow.getInput(),
      });
    })
    .catch((error) => {
      emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow setInput failed", {
        code: getErrorCode(error),
        message: error instanceof Error ? error.message : String(error),
      });
      // The same ROM can be queued again before this cancel arrives, so comparing the ROMs is not enough.
      if (getErrorCode(error) === "CANCELLED" && queuedInputsChangeRef.current !== queuedInputsChange) {
        staging.inputs = [];
        return;
      }
      if (getErrorCode(error) !== "WORKFLOW_SELECTION_SKIPPED") throw error;
    });
  return staging;
};

/**
 * Fire every addPatch synchronously (no await between iterations) so each source's staging - the
 * archive extraction inside stageSource - starts at once, overlapping the input extraction
 * and any sibling patch. The controller still applies each patch's readiness through its
 * serialized mutation queue in call order (after setInput's), so order/state is preserved; only
 * the heavy extraction now runs concurrently. A single in-place replace swaps just its one slot
 * (replacePatchAt) so the untouched patches keep their staged state + cached verdicts.
 */
const startPatchStaging = (
  workflow: ApplyWorkflow,
  handlers: ApplyWorkflowPrepareHandlers,
  { patchesAppended, patchesChanged, previousPatches, singleReplaceIndex, snapshotPatches }: WorkflowSyncDiff,
): Promise<void>[] => {
  const settlePatchMutation = (mutation: Promise<void>) =>
    mutation
      .catch((error) => {
        if (getErrorCode(error) !== "WORKFLOW_SELECTION_SKIPPED") throw error;
      })
      .finally(() => {
        handlers.onPatchState?.(workflow.getPatches());
      });
  if (!patchesChanged) return [];
  if (singleReplaceIndex >= 0)
    return [
      settlePatchMutation(
        workflow.replacePatchAt(singleReplaceIndex, snapshotPatches[singleReplaceIndex] as BinarySource),
      ),
    ];
  const additions = patchesAppended ? snapshotPatches.slice(previousPatches.length) : snapshotPatches;
  return additions.map((patch) => settlePatchMutation(workflow.addPatch(patch)));
};

/**
 * Await the input first so its state is emitted before the patches', matching the previous order
 * of UI updates; the heavy extraction already overlapped. On input failure, drain the
 * concurrently-fired patch promises before surfacing the error so none leak as unhandled.
 */
const awaitInputStaging = async (inputPromise: Promise<void>, patchAdditions: Promise<void>[]): Promise<void> => {
  try {
    await inputPromise;
  } catch (inputError) {
    await Promise.allSettled(patchAdditions);
    throw inputError;
  }
};

const awaitPatchStaging = async (patchAdditions: Promise<void>[]): Promise<void> => {
  const settled = await Promise.allSettled(patchAdditions);
  const firstFailure = settled.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (firstFailure) throw firstFailure.reason;
};

/**
 * Reads the patches of the passes queued behind this one. A pass for other ROMs is left alone: it
 * cancels this one, so it does not wait long.
 */
const createQueuedPatchReader =
  ({
    isCurrent,
    queuedPasses,
    snapshot,
    snapshotPatches,
    stagesTheSame,
    toWorkflowPatches,
    workflow,
  }: {
    /** False once another workflow took this one's place. */
    isCurrent: () => boolean;
    queuedPasses: ReadonlySet<ApplyWorkflowSessionInput>;
    snapshot: ApplyWorkflowSessionInput;
    snapshotPatches: BinarySource[];
    /** Whether a pass with these options prepares its files as this pass does. */
    stagesTheSame: (options: ApplyWorkflowSessionInput["options"]) => boolean;
    toWorkflowPatches: (patches: BinarySource[]) => BinarySource[];
    workflow: ApplyWorkflow;
  }) =>
  (): void => {
    if (!isCurrent()) return;
    const known = new Set(snapshotPatches);
    const queued = [...queuedPasses]
      .filter(({ inputs, options }) => sameBinarySourceLists(inputs, snapshot.inputs) && stagesTheSame(options))
      .flatMap(({ patches }) => toWorkflowPatches(patches));
    workflow.stagePatchesAhead?.(queued.filter((patch) => !known.has(patch)));
  };

/** Reports a finished pass to its handlers. */
const publishPreparedWorkflow = (
  workflow: ApplyWorkflow,
  handlers: ApplyWorkflowPrepareHandlers,
  snapshot: ApplyWorkflowSessionInput,
): PreparedApplyWorkflow => {
  const input = workflow.getInput();
  const patches = workflow.getPatches();
  const checksums = input?.checksums || null;
  const resolvedOutput = workflow.getSnapshot().output;
  handlers.onInputState?.(input);
  handlers.onPatchState?.(patches);
  if (input?.checksums) handlers.onChecksumReady?.(input);
  emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow finish", {
    hasChecksums: !!input?.checksums,
    inputStatus: input?.status,
    outputName: resolvedOutput.outputName,
    ready: workflow.getSnapshot().ready,
    patchCount: patches.length,
  });
  return { checksums, input, patches, workflow };
};

const replayPatchOptions = async (
  workflow: ApplyWorkflow,
  patchOptions: NonNullable<ApplyWorkflowSessionInput["patchOptions"]>,
): Promise<void> => {
  const stagedCount = workflow.getPatches().length;
  for (const [index, option] of patchOptions.entries()) {
    if (index >= stagedCount) break;
    if (!(option && Object.keys(option).length)) continue;
    await workflow.setPatchOption(index, option);
  }
};

/**
 * Stages the pass's ROM and patches, both at once. Resolves to the ROMs that the workflow then holds,
 * which is `snapshot.inputs` itself when those were staged.
 */
const stageWorkflowFiles = async ({
  appendSidecarPatches,
  diff,
  handlers,
  isInputSuperseded,
  previousInputs,
  queuedInputsChangeRef,
  readQueuedPatches,
  snapshot,
  stageQueuedPatchesRef,
  workflow,
}: {
  appendSidecarPatches: boolean;
  diff: WorkflowSyncDiff;
  handlers: ApplyWorkflowPrepareHandlers;
  isInputSuperseded: (snapshot: ApplyWorkflowSessionInput) => boolean;
  previousInputs: BinarySource[];
  queuedInputsChangeRef: MutableRefObject<number>;
  readQueuedPatches: () => void;
  snapshot: ApplyWorkflowSessionInput;
  stageQueuedPatchesRef: MutableRefObject<(() => void) | null>;
  workflow: ApplyWorkflow;
}): Promise<BinarySource[]> => {
  const inputStaging = startInputStaging({
    appendSidecarPatches,
    handlers,
    inputsChanged: diff.inputsChanged,
    isInputSuperseded,
    previousInputs,
    queuedInputsChangeRef,
    snapshot,
    workflow,
  });
  const inputPromise = inputStaging.promise;
  const patchAdditions = startPatchStaging(workflow, handlers, diff);

  // A patch dropped while the ROM loads gets a pass of its own, which starts only after this one. Read
  // it now, so an archive asks for its pick right away instead of when the ROM is done.
  if (inputPromise && handlers.selection?.promptPatchSelection !== false) {
    stageQueuedPatchesRef.current = readQueuedPatches;
    stageQueuedPatchesRef.current();
  }

  if (inputPromise) {
    await awaitInputStaging(inputPromise, patchAdditions).finally(() => {
      stageQueuedPatchesRef.current = null;
    });
    handlers.onInputState?.(workflow.getInput());
    emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow input state emitted", {
      input: workflow.getInput(),
    });
  }
  if (patchAdditions.length) await awaitPatchStaging(patchAdditions);

  // A clear-and-re-add rebuilt every stage with default options - replay the
  // session's per-patch user options (header/PPF-undo/checks) so a filtered
  // run doesn't silently drop them. A single in-place replace keeps every
  // untouched stage (and its options), and the swapped slot is a fresh patch,
  // so there is nothing to replay.
  if (diff.patchesRebuilt && snapshot.patchOptions?.length) await replayPatchOptions(workflow, snapshot.patchOptions);
  return inputStaging.inputs;
};

const rememberPickedPatches = (
  workflow: ApplyWorkflow,
  currentPatches: readonly BinarySource[],
  pickedPatches: Map<BinarySource, BinarySource>,
): void => {
  for (const [archive, picked] of workflow.getPickedPatchSources?.() ?? []) {
    if (isReactBinarySource(archive) && isReactBinarySource(picked) && currentPatches.includes(archive))
      pickedPatches.set(archive, picked);
  }
};

/** A cancelled run left its files partly staged. */
const restageOnNextRun = (
  workflow: ApplyWorkflow,
  refs: {
    forceInputWorkflowRefreshRef: MutableRefObject<boolean>;
    forcePatchWorkflowRefreshRef: MutableRefObject<boolean>;
    restageOnRunRef: MutableRefObject<boolean>;
  },
): void => {
  refs.restageOnRunRef.current = true;
  refs.forcePatchWorkflowRefreshRef.current = true;
  if (!workflow.getInput()) refs.forceInputWorkflowRefreshRef.current = true;
};

const toPrepareError = (error: unknown, snapshot: ApplyWorkflowSessionInput): Error => {
  const normalized = error instanceof Error ? error : new Error(String(error));
  if (
    (normalized as Error & { code?: string }).code === "INVALID_INPUT" &&
    snapshot.inputs.length > 1 &&
    snapshot.patches.length > 0
  ) {
    return createWorkflowFormError("AMBIGUOUS_SELECTION", "Patch target selection is required");
  }
  return normalized;
};

export {
  createQueuedPatchReader,
  diffWorkflowSync,
  publishPreparedWorkflow,
  rememberPickedPatches,
  restageOnNextRun,
  setWorkflowSettingsIfChanged,
  stageWorkflowFiles,
  toPrepareError,
};
