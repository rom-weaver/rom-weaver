import {
  gateWeaveChainChecks,
  weaveCheckTokens,
  selectWeaveMembers,
  validatePatchDependencies,
} from "../../lib/weave/weave-targets.ts";
import type { ParsedWeavePatchInput } from "../../types/weave.ts";
import { testOriginal } from "./test-original.ts";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { WeaveApplySession } from "../../lib/weave/weave-session-model.ts";
import { cheatDelivery, type ClassifiedCheatRecord } from "../../lib/cheats/index.ts";
import { emitTraceLog } from "../../lib/logging.ts";
import { sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import { throwIfAborted } from "../../lib/errors.ts";
import type {
  ApplyWorkflow,
  BrowserApplyResult,
  BrowserCreateResult,
  WorkflowProgress,
} from "../../platform/browser/browser-api.ts";
import { formatCodedErrorForDisplay, getErrorCode } from "../../presentation/errors.ts";
import { waitForBrowserOpfsBootCleanup } from "../../storage/browser/browser-opfs-cleanup.ts";
import type {
  ApplyWorkflowWeaveSources,
  ApplyWorkflowInputState,
  ApplyWorkflowPatchState,
} from "../../types/apply-workflow.ts";
import type { CompressionFormat } from "../../types/settings.ts";
import type {
  ApplyWorkflowResult,
  ProgressEvent,
  UncompressedOutputRetentionRequest,
} from "../../types/workflow-runtime-types.ts";
import { waitForPatchStackReady } from "./wait-for-patch-stack-ready.ts";
import type { StagedInputInfo } from "./apply-session-types.ts";
import { ApplyWorkflowFormView } from "./apply-workflow-form-view.tsx";
import { CheatDatabaseSection } from "./components/cheat-database-section.tsx";
import { getPracticeCheatCatalog } from "./guided-cheat-sample.ts";
import {
  type ApplyWorkflowPrepareHandlers,
  type ApplyWorkflowSessionInput,
  type ApplyWorkflowSyncState,
  createBaseApplyWorkflowSettings,
  createPatchStageInfoMapper,
  createWorkflowOutputOverridesKey,
  createWorkflowPreparationSettingsKey,
  createWorkflowSettingsKey,
  emitApplyWorkflowTrace,
  getApplyOutputCompression,
  getAutomaticApplyOutputName,
  getOutputSourceKey,
  getWorkflowReadinessError,
  isReactBinarySource,
  normalizeApplyResult,
  type PatchStageInfo,
  type PreparedApplyWorkflow,
  type StageBatchHandlers,
  type StageBatchMember,
  summarizeApplyWorkflowSources,
  toPatchStageInfo,
  toStagedInputInfos,
} from "./apply-workflow-staging-model.ts";
import { resolveWeaveArchiveFormat } from "./weave-export.tsx";
import { useCandidateSelection } from "./candidate-selection.tsx";
import { Modal } from "./components/ds/modal.tsx";
import { SelectionTree } from "./components/ds/selection.tsx";
import { useInputSelectionHandler } from "./input-selection-handler.ts";
import { getBinarySourceListStableIds, sameBinarySourceLists } from "./input-session-helpers.ts";
import type { BinarySource } from "./patcher-form.ts";
import { isApplyButtonActionable } from "./patcher-view-models.ts";
import { useLocalApplyPatchFormSession } from "./patcher-form-session.ts";
import type { ApplyPatchFormProps, CandidateSelectionPrompt } from "./public-types.ts";
import {
  getDefaultCompressionArchive,
  getDefaultCompressionMode,
  toApplyWorkflowSettings,
  useApplySettings,
  useRomWeaverAssetBaseUrl,
  useUiLocalizer,
} from "./settings-context.tsx";
import { getEmulatorJsCore } from "./components/emulatorjs.ts";
import { offerApplyEntry } from "./emulator-session-store.ts";
import { shouldRetainEmulatorOutput } from "./emulator-retention-policy.ts";
import { useCombinedPatch } from "./use-combined-patch.tsx";
import { countDropEntries, readDropEntries } from "./drop-destination.ts";
import { useApplyWeaveExport } from "./use-apply-weave-export.ts";
import { getApplyOutputVerification, useApplyWeaveChainStatus } from "./use-apply-weave-chain-status.ts";
import { useApplyCheats } from "./use-apply-cheats.ts";
import { useApplyPatchEnablement } from "./use-apply-patch-enablement.ts";
import { canApplySelection } from "./apply-selection.ts";
import {
  type WeavePatchMeta,
  type WeaveSessionControllers,
  mergeWeaveMetaForIds,
  useWeaveApplySession,
} from "./use-weave-apply-session.ts";
import { patchInputOverridesForRuntime, resolvePatchInputBases, type PatchInputBasis } from "./patch-input-basis.ts";
import { useUnifiedApplyDrop } from "./use-unified-apply-drop.ts";
import { createWorkflowFormError, getReactBinarySourceFileName, toReactProgressEvent } from "./workflow-adapters.ts";
import { usePageDropForwarder } from "./workflow-form-effects.ts";
import { createReactWorkflowId } from "./workflow-form-utils.ts";
import { createWorkflowHandle, loadBrowserApi } from "./workflow-loader.ts";
import { createApplyWorkflowSnapshotStore, getEnabledPatchTargetSizes } from "./apply-workflow-snapshot-store.ts";
import { describeAgentSource, useAgentWorkflow } from "../../webapp/agent/workflow-registry.ts";
import type { WeaveRomExpectation } from "../../lib/workflow/apply-weave-rom-check.ts";

// The weave's `rom.checks` and `rom.member`, which the workflow verifies against the supplied ROM
// for every weave, whatever its patches target. `rom.member` is passed even without checks: a bare
// ROM file always stands in for it.
const weaveRomExpectation = (session: WeaveApplySession | null): Partial<WeaveRomExpectation> | undefined => {
  const checks = weaveCheckTokens(session?.romChecks);
  const member = session?.romMember;
  if (!(checks || member)) return undefined;
  return { ...(checks ? { checks } : {}), ...(member ? { member } : {}) };
};

// A patch parses eagerly (its extraction overlaps the ROM's), but its addPatch mutation is queued
// behind the ROM's setInput, so the staged info would otherwise only reach the card once the ROM
// finishes. Build the parsed info for a single patch straight from the workflow so the card can leave
// "Reading…" the moment the patch is read, independent of the ROM. The target label stays "None
// selected" until the ROM resolves it; the deferred dry-run fills in the verdict afterward.
const buildEagerPatchStageInfo = (
  workflow: ApplyWorkflow,
  snapshot: ApplyWorkflowSessionInput,
  order: number,
): PatchStageInfo | null => {
  const patch = workflow.getPatches()[order];
  // Only reveal once the patch is actually prepared + parsed ("ready"): its leaf name, size, format,
  // and requirements are populated. A patch still extracting or awaiting an archive-entry selection
  // has only its raw source info, so revealing it would replace the "Reading…" card with a bare,
  // wrong-looking one (raw archive name, no drawers). Leave those staging until the parse lands.
  if (!patch || patch.status !== "ready") return null;
  const patchSource = workflow.getPatchSources().filter(isReactBinarySource)[order];
  const fileName = getReactBinarySourceFileName(patchSource ?? snapshot.patches[order] ?? null, `Patch ${order + 1}`);
  const buildInfo = createPatchStageInfoMapper(toStagedInputInfos(workflow.getInput(), snapshot.inputs));
  return buildInfo(patch, order, fileName);
};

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
  if (
    !patchesChanged ||
    patchesAppended ||
    forcePatchWorkflowRefresh ||
    preparationSettingsChanged ||
    inputsChanged ||
    !snapshotPatches.length ||
    snapshotPatches.length !== previousPatches.length
  )
    return -1;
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
  !forcePatchWorkflowRefresh &&
  !preparationSettingsChanged &&
  !inputsChanged &&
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

function ApplyPatchForm(props: ApplyPatchFormProps) {
  const { onApplyComplete, onInputsChange, onPatchesChange, onProgress: onProgressChange, threads } = props;
  const mode = props.mode === "bundle" ? "weave" : (props.mode ?? "apply");
  const providerSettings = useApplySettings();
  const providerAssetBaseUrl = useRomWeaverAssetBaseUrl();
  const resolvedAssetBaseUrl = props.assetBaseUrl || providerAssetBaseUrl;
  const { startup } = props;
  const handleSelectionCancelledRef = useRef<(request: CandidateSelectionPrompt) => void>(() => undefined);
  const { candidateSelectionDialog, selectFile } = useCandidateSelection({
    onCancelSelection: (request) => handleSelectionCancelledRef.current(request),
  });
  const [patchInputBasis, setPatchInputBasis] = useState<PatchInputBasis>("auto");
  const patchInputBasisRef = useRef<PatchInputBasis>(patchInputBasis);
  patchInputBasisRef.current = patchInputBasis;
  const [creatingCombined, setCreatingCombined] = useState(false);
  const [completedOutput, setCompletedOutput] = useState<BrowserApplyResult["output"] | null>(null);
  const [completedCheats, setCompletedCheats] = useState<BrowserApplyResult["cheats"]>();
  const [preStageOutputEstimate, setPreStageOutputEstimate] = useState<{
    compression: CompressionFormat;
    name: string;
    sourceKey: string;
  } | null>(null);
  const [workflowSnapshotStore] = useState(() => createApplyWorkflowSnapshotStore());
  const workflowSnapshot = useSyncExternalStore(
    workflowSnapshotStore.subscribe,
    workflowSnapshotStore.getSnapshot,
    workflowSnapshotStore.getSnapshot,
  );
  const expectedWorkflowPatchCountRef = useRef(0);
  const handleApplyComplete = useCallback(
    (result: BrowserApplyResult) => {
      setCompletedOutput(result.output);
      setCompletedCheats(result.cheats);
      onApplyComplete?.(result);
    },
    [onApplyComplete],
  );
  const workflowIdRef = useRef(createReactWorkflowId("react-apply"));
  const mutationQueueRef = useRef(Promise.resolve<void>(undefined));
  const selectFileRef = useRef(selectFile);
  selectFileRef.current = selectFile;
  // id matches webapp-root's `currentView` so root routing targets the active tab.
  useInputSelectionHandler(
    mode === "create" ? "creator" : mode === "weave" ? "weave" : "patcher",
    selectFile,
    props.active !== false,
  );
  const lastInputsRef = useRef<BinarySource[]>([]);
  const forceInputWorkflowRefreshRef = useRef(false);
  const lastPatchOrderRef = useRef("");
  const forcePatchWorkflowRefreshRef = useRef(false);
  /** A cancelled run left its files partly staged. The next Apply stages them again, so it MUST NOT wait for them. */
  const restageOnRunRef = useRef(false);
  const [workflowHandle] = useState(() => createWorkflowHandle<ApplyWorkflow>());
  const selectedCheatsRef = useRef<ClassifiedCheatRecord[]>([]);
  const selectedCheatPositionsRef = useRef<number[]>([]);
  const selectedCheatWeavePositionsRef = useRef<number[]>([]);
  const [cheatConflictMessage, setCheatConflictMessage] = useState("");
  // Mirrors the cheat card's On switches so the header controls in step 3 and step 4 can refuse a strip.
  const [cheatsOn, setCheatsOn] = useState(false);
  const [cheatsPresent, setCheatsPresent] = useState(false);
  const [cheatNames, setCheatNames] = useState<string[]>([]);
  const [practiceCheatSample, setPracticeCheatSample] = useState(false);
  const preparedWorkflowRef = useRef<ApplyWorkflow | null>(null);
  const weaveSourcesRef = useRef<ApplyWorkflowWeaveSources | null>(null);
  const workflowSyncRef = useRef<ApplyWorkflowSyncState>({
    executionSettingsKey: "",
    inputs: [],
    patches: [],
    preparationSettingsKey: "",
  });
  /** The inputs of the most recently queued pass: what the workflow holds once the queue drains. */
  const queuedInputsRef = useRef<BinarySource[]>([]);
  /** Counts the changes to `queuedInputsRef`. Adding back the same ROM still counts as a change. */
  const queuedInputsChangeRef = useRef(0);
  /** For each listed archive with one picked patch, that patch: the workflow holds it, not the archive. */
  const pickedPatchesRef = useRef(new Map<BinarySource, BinarySource>());
  const toWorkflowPatches = useCallback(
    (patches: BinarySource[]) => patches.map((patch) => pickedPatchesRef.current.get(patch) ?? patch),
    [],
  );
  /** The reverse: the list keeps showing the archive, so a pick MUST NOT look like a newly found patch. */
  const toListedPatches = useCallback((patches: BinarySource[]) => {
    const listed = new Map([...pickedPatchesRef.current].map(([archive, picked]) => [picked, archive]));
    return patches.map((patch) => listed.get(patch) ?? patch);
  }, []);
  const workflowOutputOverridesKeyRef = useRef("");
  const prepareHandlersRef = useRef<ApplyWorkflowPrepareHandlers | null>(null);
  /** The staging passes that have not started yet. */
  const queuedStagePassesRef = useRef(new Set<ApplyWorkflowSessionInput>());
  /** Set while a pass waits for its ROM: reads the patches of the passes queued behind it. */
  const stageQueuedPatchesRef = useRef<(() => void) | null>(null);
  const { onSettingsChange } = props;
  const handleSettingsChange = useCallback(
    (nextSettings: Parameters<NonNullable<ApplyPatchFormProps["onSettingsChange"]>>[0]) => {
      onSettingsChange?.(nextSettings);
      // Prepare/run sync the workflow's name, but clearing the field must hand naming back to the
      // workflow now, or its stale manual name keeps resolving as the "automatic" name.
      const workflow = workflowHandle.peek();
      const previous = JSON.parse(workflowOutputOverridesKeyRef.current || "{}") as {
        compression?: string;
        outputName?: string;
      };
      if (sanitizeTypedOutputName(nextSettings.output?.outputName) || !previous.outputName) return;
      if (!workflow) return;
      workflowOutputOverridesKeyRef.current = JSON.stringify({ ...previous, outputName: "" });
      const run = mutationQueueRef.current.catch(() => undefined).then(() => workflow.setOutputName(""));
      mutationQueueRef.current = run.then(
        () => undefined,
        () => undefined,
      );
    },
    [onSettingsChange, workflowHandle],
  );
  const propsWithSettings = {
    ...props,
    onSettingsChange: handleSettingsChange,
    defaultSettings: props.defaultSettings || providerSettings,
    settings: props.settings,
  };
  const sourceSettings = props.settings || props.defaultSettings || providerSettings;
  const traceSettings = useMemo(() => toApplyWorkflowSettings(sourceSettings), [sourceSettings]);
  const storedWeavePackage = String(traceSettings.output?.weavePackage ?? "");
  const storedWeaveContents = storedWeavePackage.includes(":") ? storedWeavePackage.split(":")[1] : storedWeavePackage;
  const defaultWeaveContents = storedWeaveContents === "rom" ? "rom" : "patches";
  const defaultWeaveFormat = resolveWeaveArchiveFormat(
    getDefaultCompressionArchive(getDefaultCompressionMode(traceSettings)),
  );
  const emitApplyFormInputTrace = useCallback(
    (message: string, details?: Record<string, unknown>) => {
      emitTraceLog(
        {
          logLevel: traceSettings.logging?.level,
          namespace: "react:apply-form",
          onLog: traceSettings.logging?.sink,
        },
        message,
        details || {},
      );
    },
    [traceSettings],
  );

  const syncInputSelectionRefs = useCallback((inputs: BinarySource[]) => {
    if (!sameBinarySourceLists(lastInputsRef.current, inputs)) {
      if (lastInputsRef.current.length > 0 && inputs.length === 0) forceInputWorkflowRefreshRef.current = true;
      lastInputsRef.current = inputs.slice();
      weaveSourcesRef.current = null;
    }
  }, []);

  const syncPatchSelectionRefs = useCallback((patches: BinarySource[]) => {
    const patchOrder = getBinarySourceListStableIds(patches).join("|");
    const previousOrder = lastPatchOrderRef.current;
    if (previousOrder !== patchOrder) {
      // A pure append leaves the existing patches (and their staged OPFS copies + resolved
      // selections) untouched, so prepareWorkflow's patchesAppended path can addPatch just the new
      // tail. Forcing a full refresh there would clearPatches and re-stage everything - re-extracting
      // unchanged inputs and racing their still-open OPFS handles, which is what made re-uploading the
      // same archive to pick a second entry fail. Only a rearranged/shrunken prefix needs the refresh.
      const isAppend = previousOrder !== "" && patchOrder.startsWith(`${previousOrder}|`);
      if (!isAppend) forcePatchWorkflowRefreshRef.current = true;
      lastPatchOrderRef.current = patchOrder;
      weaveSourcesRef.current = null;
    }
  }, []);

  const syncSelectionRefs = useCallback(
    (snapshot: ApplyWorkflowSessionInput) => {
      syncInputSelectionRefs(snapshot.inputs);
      syncPatchSelectionRefs(snapshot.patches);
    },
    [syncInputSelectionRefs, syncPatchSelectionRefs],
  );

  const handleLocalInputsChange = useCallback(
    (nextInputs: BinarySource[]) => {
      setCompletedOutput(null);
      setCompletedCheats(undefined);
      syncInputSelectionRefs(nextInputs);
      onInputsChange?.(nextInputs);
    },
    [onInputsChange, syncInputSelectionRefs],
  );

  // Patch enable toggles (the loom On/Off switch): disabled patches stay on
  // the bench but are excluded from the apply run. Keyed by stable patch-slot id
  // so replacements/reorders/removals keep the right patches off.
  const {
    disabledPatchIds,
    filterEnabledPatchRun,
    getDisabledPatchIndexes,
    getPatchIds,
    seedPatchEnablement,
    syncPatchTracking,
    togglePatchEnabled,
  } = useApplyPatchEnablement();

  const [invalidDraftPatchErrors, setInvalidDraftPatchErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const onDraftValidityChange = useCallback((id: string, error: string | null) => {
    setInvalidDraftPatchErrors((previous) => {
      if ((previous.get(id) || null) === error) return previous;
      const next = new Map(previous);
      if (error) next.set(id, error);
      else next.delete(id);
      return next;
    });
  }, []);
  const applyValidationError = getPatchIds()
    .filter((id) => !disabledPatchIds.has(id))
    .map((id) => invalidDraftPatchErrors.get(id))
    .find(Boolean);
  // Weave export still writes disabled patches (as optional entries with their
  // checks), so a malformed draft on any patch blocks it.
  const weaveValidationError = getPatchIds()
    .map((id) => invalidDraftPatchErrors.get(id))
    .find(Boolean);

  // A `?weave=` boot session: once the delivered patch files land, it seeds
  // enablement/output defaults exactly once and keeps the per-patch metadata.
  // Controllers are created further down, so the hook reads them through a ref.
  const [localWeaveSession, setLocalWeaveSession] = useState<WeaveApplySession | null>(null);
  const [weaveDismissed, setWeaveDismissed] = useState(false);
  const propWeaveSession = props.weaveSession ?? props.bundleSession;
  const weaveSessionKey = propWeaveSession?.key;
  // biome-ignore lint/correctness/useExhaustiveDependencies: The bundle session key intentionally triggers a dismissal reset.
  useEffect(() => {
    setWeaveDismissed(false);
  }, [weaveSessionKey]);
  const activeWeaveSession = weaveDismissed ? null : localWeaveSession || propWeaveSession || null;
  const activeWeaveSessionRef = useRef(activeWeaveSession);
  activeWeaveSessionRef.current = activeWeaveSession;
  useEffect(() => {
    setPatchInputBasis(activeWeaveSession?.patchBasis || "auto");
  }, [activeWeaveSession]);
  const weaveControllersRef = useRef<WeaveSessionControllers>({ output: null, patchStack: null });
  const applyStartedRef = useRef(false);
  const {
    memberChecksSkipped,
    weaveDefaultsPending,
    handleWeavePatchesChange,
    weaveMetaById,
    memberLaneChecksRef,
    updateWeaveMeta,
    updateWeaveMetaForIds,
  } = useWeaveApplySession({
    weaveSession: activeWeaveSession,
    controllersRef: weaveControllersRef,
    getPatchIds,
    seedPatchEnablement,
    applyStartedRef,
  });

  // Metadata edits MUST invalidate the workflow name because the source identities stay unchanged.
  useEffect(() => {
    if (weaveMetaById.size) workflowSnapshotStore.invalidateOutputName();
  }, [weaveMetaById, workflowSnapshotStore]);

  // Declared chain metadata (weave/user basis + checks) per patch index, forwarded into the
  // plan-mode validation so the engine resolves each patch's basis with the same declarations
  // the apply run will enforce.
  const weaveMetaRef = useRef(weaveMetaById);
  weaveMetaRef.current = weaveMetaById;
  const updateWeaveMetaImmediately = useCallback(
    (id: string, updates: Partial<WeavePatchMeta>) => {
      const next = new Map(weaveMetaRef.current);
      next.set(id, { ...next.get(id), ...updates });
      weaveMetaRef.current = next;
      updateWeaveMeta(id, updates);
      if ("input" in updates || "inputChecks" in updates || "outputChecks" in updates) {
        const ids = getPatchIds();
        void (async () => {
          for (const [index, patchId] of ids.entries()) {
            const meta = next.get(patchId);
            await weaveControllersRef.current.patchStack?.setPatchOption?.(index, {
              id: meta?.id || patchId,
              input: meta?.input,
              // A lane with no authored input checks keeps the ones the
              // identify record supplied at session load.
              inputChecks: weaveCheckTokens(meta?.inputChecks) ?? memberLaneChecksRef.current.get(patchId),
              outputChecks: weaveCheckTokens(meta?.outputChecks),
              revalidate: index === ids.length - 1,
            });
          }
        })();
      }
    },
    [getPatchIds, memberLaneChecksRef, updateWeaveMeta],
  );
  const updateWeaveMetaForIdsImmediately = useCallback(
    (ids: readonly string[], updates: Partial<WeavePatchMeta>) => {
      weaveMetaRef.current = mergeWeaveMetaForIds(weaveMetaRef.current, ids, updates);
      updateWeaveMetaForIds(ids, updates);
    },
    [updateWeaveMetaForIds],
  );
  const buildChainMeta = useCallback(
    (patches: BinarySource[]) => {
      const chainMeta = new Map<
        number,
        {
          id?: string;
          input?: ParsedWeavePatchInput;
          basis?: "auto" | "base" | "previous";
          inputChecks?: string;
          outputChecks?: string;
        }
      >();
      const disabled = getDisabledPatchIndexes(patches);
      const ids = getPatchIds().slice(0, patches.length);
      const resolved = resolvePatchInputBases({
        disabled: patches.map((_, index) => disabled.has(index)),
        mode: patchInputBasisRef.current,
        overrides: ids.map((id) => weaveMetaRef.current.get(id || "")?.basis),
      });
      const gatedChecks = gateWeaveChainChecks(
        ids.map((id, index) => {
          const meta = weaveMetaRef.current.get(id || "");
          const inputChecks = weaveCheckTokens(meta?.inputChecks);
          return {
            target: meta?.target,
            input: meta?.input,
            enabled: !disabled.has(index),
            authoredInputChecks: !!inputChecks,
            inputChecks,
            outputChecks: weaveCheckTokens(meta?.outputChecks),
          };
        }),
      );
      ids.forEach((id, index) => {
        const meta = weaveMetaRef.current.get(id || "");
        const { inputChecks, outputChecks } = gatedChecks[index] || {};
        const basis = resolved[index] || "auto";
        chainMeta.set(index, {
          id: meta?.id || id,
          ...(meta?.input ? { input: meta.input } : {}),
          ...(basis === "auto" ? {} : { basis }),
          ...(inputChecks ? { inputChecks } : {}),
          ...(outputChecks ? { outputChecks } : {}),
        });
      });
      return chainMeta;
    },
    [getDisabledPatchIndexes, getPatchIds],
  );

  // Latest patch list mirror for flows outside the staging pipeline (weave export, archive picks).
  const currentPatchesRef = useRef<BinarySource[]>(props.patches ?? props.defaultPatches ?? []);
  const handlePatchInputBasisChange = useCallback(
    (index: number, basis: PatchInputBasis) => {
      const ids = getPatchIds();
      const id = ids[index];
      if (!id) return;
      if (basis === "auto" && patchInputBasis !== "auto") {
        const disabled = getDisabledPatchIndexes(currentPatchesRef.current);
        const resolved = resolvePatchInputBases({
          disabled: ids.map((_, patchIndex) => disabled.has(patchIndex)),
          mode: patchInputBasis,
          overrides: ids.map((patchId) => weaveMetaRef.current.get(patchId)?.basis),
        });
        ids.forEach((patchId, patchIndex) => {
          const resolvedBasis = resolved[patchIndex];
          updateWeaveMetaImmediately(patchId, {
            basis: patchIndex === index || resolvedBasis === "auto" ? undefined : resolvedBasis,
          });
        });
        patchInputBasisRef.current = "auto";
        setPatchInputBasis("auto");
        return;
      }
      updateWeaveMetaImmediately(id, {
        basis: basis === "auto" || basis === patchInputBasis ? undefined : basis,
      });
    },
    [getDisabledPatchIndexes, getPatchIds, patchInputBasis, updateWeaveMetaImmediately],
  );
  // Ordered patch file names as state (the refs above don't re-render): drives
  // the weave chain-intact check for output verification + its notice.
  const [currentPatchNames, setCurrentPatchNames] = useState<readonly string[]>([]);
  const chainPlans = workflowSnapshot.chainPlans;

  const handleLocalPatchesChange = useCallback(
    (nextPatches: BinarySource[]) => {
      // A changed patch list starts a new run, so the sticky Apply-started guard resets.
      applyStartedRef.current = false;
      setCompletedOutput(null);
      setCompletedCheats(undefined);
      if (!nextPatches.length) {
        setLocalWeaveSession(null);
        setWeaveDismissed(true);
      }
      syncPatchTracking(nextPatches);
      currentPatchesRef.current = nextPatches;
      // An archive that is removed and added again asks for a new pick.
      for (const archive of pickedPatchesRef.current.keys())
        if (!nextPatches.includes(archive)) pickedPatchesRef.current.delete(archive);
      setCurrentPatchNames(
        nextPatches.map((patch, index) => getReactBinarySourceFileName(patch, `Patch ${index + 1}`)),
      );
      handleWeavePatchesChange(nextPatches);
      syncPatchSelectionRefs(nextPatches);
      onPatchesChange?.(nextPatches);
    },
    [handleWeavePatchesChange, onPatchesChange, syncPatchSelectionRefs, syncPatchTracking],
  );

  const { weaveChainStatus, weaveSessionMatches } = useApplyWeaveChainStatus({
    activeWeaveSession,
    weaveMetaById,
    currentPatchNames,
    disabledPatchIds,
  });
  // The weave's expected ROM follows the chain like its expected output: only while the bench holds
  // the weave's patch list (names in order; toggles aside) do its rom.checks and ROM attribution
  // describe this apply. Otherwise they stand down, and they apply again when the bench matches.
  // weaveChainStatus cannot decide this: it stays null until the weave's metadata is seeded, which
  // happens only once the list first matches.
  const weaveRomEnforced = weaveSessionMatches;
  const weaveRomEnforcedRef = useRef(weaveRomEnforced);
  weaveRomEnforcedRef.current = weaveRomEnforced;

  // Reactive owner of the weave's expected-output check: engaged only while the
  // full authored chain is enabled (the weave's output.checks describe exactly
  // that result), stood down otherwise. Runs through the same per-patch option
  // path as user edits; the carrier index is found by value so reorders and
  // clears stay aligned.
  // Every declared algorithm is seeded. The workflow skips the check for disc assets (as the CLI does) and
  // whenever finishing could change the last step's bytes.
  const weaveOutputChecks = activeWeaveSession?.chainEndpointChecks.output?.checksums;
  const weaveOutputChecksum = Object.entries(weaveOutputChecks || {})
    .map(([algorithm, digest]) => `${algorithm}=${digest}`)
    .join(",");
  const seededWeaveOutputChecksumRef = useRef("");
  useEffect(() => {
    const staleChecksum = seededWeaveOutputChecksumRef.current;
    const hasStale = staleChecksum !== "" && staleChecksum !== weaveOutputChecksum;
    if ((!weaveOutputChecksum || weaveChainStatus === null) && !hasStale) return;
    const desired = weaveChainStatus === "full" ? weaveOutputChecksum : "";
    const targetIndex = (activeWeaveSession?.entries.length ?? 0) - 1;
    const abort = new AbortController();
    void (async () => {
      // Wait for the stack to settle (same readiness rule as the session seeding)
      // so the option lands on staged items instead of racing their staging.
      await waitForPatchStackReady(weaveControllersRef.current.patchStack, { signal: abort.signal });
      if (abort.signal.aborted) return;
      const stack = weaveControllersRef.current.patchStack;
      // A previous weave session's value stays on its patch when the bench switches sessions
      // (patches append); clear it so it cannot reject an apply of the remaining patches.
      if (hasStale) {
        const staleItems = stack?.getState().items || [];
        for (let index = 0; index < staleItems.length; index++) {
          if ((staleItems[index]?.validateOutputChecksum || "") === staleChecksum)
            await Promise.resolve(stack?.setPatchOption?.(index, { validateOutputChecksum: "" }));
        }
        if (abort.signal.aborted) return;
        seededWeaveOutputChecksumRef.current = "";
      }
      if (!weaveOutputChecksum || weaveChainStatus === null) return;
      const items = stack?.getState().items || [];
      const carrierIndex = items.findIndex((item) => (item.validateOutputChecksum || "") === weaveOutputChecksum);
      if (desired) {
        if (carrierIndex === targetIndex) return;
        if (carrierIndex >= 0)
          await Promise.resolve(stack?.setPatchOption?.(carrierIndex, { validateOutputChecksum: "" }));
        if (!abort.signal.aborted && targetIndex >= 0 && targetIndex < items.length) {
          seededWeaveOutputChecksumRef.current = weaveOutputChecksum;
          await Promise.resolve(stack?.setPatchOption?.(targetIndex, { validateOutputChecksum: weaveOutputChecksum }));
        }
        return;
      }
      if (carrierIndex >= 0)
        await Promise.resolve(stack?.setPatchOption?.(carrierIndex, { validateOutputChecksum: "" }));
    })();
    return () => {
      abort.abort();
    };
  }, [activeWeaveSession, weaveChainStatus, weaveOutputChecksum]);

  // The output-verification line: whether the applied FINAL result will be checked against an
  // expected output, and why not when it won't. Plan-driven when the chain plans carry a
  // final-step output expectation (declared per-patch checks or the last patch's embedded
  // target); the weave-level expected output (seeded onto the last patch only while the full
  // authored chain is enabled in order) is the fallback source.
  const enabledPatchCount = currentPatchNames.length - disabledPatchIds.size;
  const localizer = useUiLocalizer();
  const outputVerification = useMemo(
    () =>
      getApplyOutputVerification({ weaveChainStatus, weaveOutputChecksum, chainPlans, enabledPatchCount, localizer }),
    [weaveChainStatus, weaveOutputChecksum, chainPlans, enabledPatchCount, localizer],
  );

  // Set while the form is unmounted. Work queued before that, or after it by a promise that was still
  // pending, would build a new workflow that nothing disposes.
  const closedRef = useRef(false);
  const queueMutation = useCallback(<TValue,>(callback: () => Promise<TValue>) => {
    const run = mutationQueueRef.current
      .catch(() => undefined)
      .then(() => {
        if (closedRef.current) throw createWorkflowFormError("CANCELLED", "Workflow was cancelled");
        return callback();
      });
    mutationQueueRef.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }, []);

  const resetWorkflow = useCallback(() => {
    const workflow = workflowHandle.reset();
    workflowSnapshotStore.setWorkflow(null);
    expectedWorkflowPatchCountRef.current = 0;
    preparedWorkflowRef.current = null;
    weaveSourcesRef.current = null;
    forceInputWorkflowRefreshRef.current = false;
    restageOnRunRef.current = false;
    workflowSyncRef.current = { executionSettingsKey: "", inputs: [], patches: [], preparationSettingsKey: "" };
    queuedInputsRef.current = [];
    queuedInputsChangeRef.current += 1;
    workflowOutputOverridesKeyRef.current = "";
    prepareHandlersRef.current = null;
    void workflow?.dispose();
  }, [workflowHandle, workflowSnapshotStore]);

  const retainUncompressedOutput = useCallback(async (request: UncompressedOutputRetentionRequest) => {
    if (!shouldRetainEmulatorOutput(request)) return;
    const core = getEmulatorJsCore(request.platform, request.fileName);
    if (!core) return;
    // A failed boot sweep must not stop the entry from being retained for the session.
    await waitForBrowserOpfsBootCleanup().catch(() => undefined);
    const artifact = await request.retain();
    try {
      offerApplyEntry({
        artifact,
        core,
        fileName: request.fileName,
        platform: request.platform,
        sizeBytes: artifact.size,
        sourceSha1: request.inputSha1,
      });
    } catch (error) {
      await artifact.dispose().catch(() => undefined);
      throw error;
    }
  }, []);

  const getWorkflow = useCallback(async () => {
    const workflow = await workflowHandle.get(() =>
      loadBrowserApi().then(
        ({ ApplyWorkflow }) =>
          () =>
            new ApplyWorkflow({
              ...(resolvedAssetBaseUrl ? { assetBaseUrl: resolvedAssetBaseUrl } : {}),
              id: workflowIdRef.current,
              preparationCache: props.preparationCache,
              retainUncompressedOutput,
              selectFile: async (request) => {
                if (request.role === "input") {
                  const session = activeWeaveSessionRef.current;
                  const members =
                    session?.entries.flatMap((entry) =>
                      [entry.input, entry.target].flatMap((reference) =>
                        reference && "rom" in reference && reference.member ? [reference.member] : [],
                      ),
                    ) || [];
                  if (session?.romMember) members.push(session.romMember);
                  const selection = selectWeaveMembers(members, request.candidates);
                  if (selection) return selection;
                }
                const handlers = prepareHandlersRef.current;
                const promptInputSelection = handlers?.selection?.promptInputSelection !== false;
                const promptPatchSelection = handlers?.selection?.promptPatchSelection !== false;
                if (
                  (request.role === "input" && !promptInputSelection) ||
                  (request.role === "patch" && !promptPatchSelection)
                )
                  throw createWorkflowFormError(
                    "WORKFLOW_SELECTION_SKIPPED",
                    `${request.sourceName} requires selection`,
                  );
                return selectFileRef.current(request);
              },
            }),
      ),
    );
    if (workflowHandle.peek() === workflow) workflowSnapshotStore.setWorkflow(workflow);
    return workflow;
  }, [props.preparationCache, resolvedAssetBaseUrl, retainUncompressedOutput, workflowHandle, workflowSnapshotStore]);

  useEffect(() => {
    closedRef.current = false;
    return () => {
      closedRef.current = true;
      resetWorkflow();
    };
  }, [resetWorkflow]);

  const emitWorkflowProgress = useCallback(
    (event: WorkflowProgress, onProgress?: (event: ProgressEvent) => void) => {
      const progressEvent = toReactProgressEvent(event);
      onProgressChange?.(progressEvent);
      onProgress?.(progressEvent);
      return { progressEvent, workflowProgress: event };
    },
    [onProgressChange],
  );

  const applyOutputOverrides = useCallback(async (workflow: ApplyWorkflow, snapshot: ApplyWorkflowSessionInput) => {
    const manualOutputName =
      typeof snapshot.options.output?.outputName === "string" && snapshot.options.output.outputName.trim()
        ? snapshot.options.output.outputName
        : "";
    // An empty name hands naming back to the workflow's automatic name (cheats, archive names).
    await workflow.setOutputName(manualOutputName);
    const compressionMode = snapshot.options.output?.compression || "auto";
    if (compressionMode !== "auto") await workflow.setOutputFormat(compressionMode);
  }, []);

  const syncWorkflowOutputOverrides = useCallback(
    async (
      workflow: ApplyWorkflow,
      snapshot: ApplyWorkflowSessionInput,
      baseSettings: ReturnType<typeof createBaseApplyWorkflowSettings>,
      baseSettingsChanged: boolean,
      options: { baseSettingsApplied?: boolean; force?: boolean } = {},
    ) => {
      const outputOverridesKey = createWorkflowOutputOverridesKey(snapshot);
      const outputOverridesChanged = workflowOutputOverridesKeyRef.current !== outputOverridesKey;
      if (!(baseSettingsChanged || outputOverridesChanged || options.force)) {
        emitApplyWorkflowTrace(snapshot.options, "workflow output overrides unchanged", {
          compression: snapshot.options.output?.compression || "auto",
          outputName: snapshot.options.output?.outputName || "",
        });
        return;
      }
      emitApplyWorkflowTrace(snapshot.options, "workflow output overrides applying", {
        baseSettingsChanged,
        force: options.force === true,
        outputOverridesChanged,
        outputName: snapshot.options.output?.outputName || "",
      });
      if (!options.baseSettingsApplied) await workflow.setSettings(baseSettings);
      await applyOutputOverrides(workflow, snapshot);
      workflowOutputOverridesKeyRef.current = outputOverridesKey;
    },
    [applyOutputOverrides],
  );

  // A pass that changes the ROM waits behind queued passes, and the pass running now can be staging
  // the old ROM, or hashing it for the weave's checks. Cancel both when the queued inputs change, so
  // the new ROM does not wait for the old one; passes still queued for the old ROM skip that work too
  // (see isInputSuperseded).
  const noteQueuedInputs = useCallback(
    (snapshot: ApplyWorkflowSessionInput) => {
      const previous = queuedInputsRef.current;
      queuedInputsRef.current = snapshot.inputs;
      if (sameBinarySourceLists(previous, snapshot.inputs)) return;
      queuedInputsChangeRef.current += 1;
      const workflow = workflowHandle.peek();
      workflow?.cancelWeaveRomHash?.();
      workflow?.cancelInputStaging?.();
    },
    [workflowHandle],
  );

  // True once a newer queued pass replaces this snapshot's ROM.
  const isInputSuperseded = useCallback(
    (snapshot: ApplyWorkflowSessionInput) => !sameBinarySourceLists(queuedInputsRef.current, snapshot.inputs),
    [],
  );
  const prepareWorkflow = useCallback(
    async <TValue,>(
      snapshot: ApplyWorkflowSessionInput,
      handlers: ApplyWorkflowPrepareHandlers,
      callback: (prepared: {
        checksums: Record<string, string> | null;
        input: ApplyWorkflowInputState | null;
        patches: ApplyWorkflowPatchState[];
        workflow: ApplyWorkflow;
      }) => Promise<TValue>,
    ): Promise<TValue> => {
      syncSelectionRefs(snapshot);
      expectedWorkflowPatchCountRef.current = snapshot.patches.length;
      restageOnRunRef.current = false;
      workflowSnapshotStore.setOutputSourceKey("");
      emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow start", {
        inputCount: snapshot.inputs.length,
        inputs: summarizeApplyWorkflowSources(snapshot.inputs, "Input"),
        patchCount: snapshot.patches.length,
      });
      // The UI MUST keep an estimate until the current source set resolves in the workflow snapshot.
      setPreStageOutputEstimate({
        compression: getApplyOutputCompression(snapshot, null),
        name: getAutomaticApplyOutputName(snapshot, null, []),
        sourceKey: getOutputSourceKey(snapshot.inputs, snapshot.patches),
      });
      const workflow = await getWorkflow();
      // A reset that raced the load already cleared these refs (and disposed the
      // workflow); don't repopulate them with the stale instance. The prepare
      // still runs and fails on the disposed workflow like a post-sync-create
      // reset always has.
      if (workflowHandle.peek() === workflow) {
        preparedWorkflowRef.current = workflow;
        prepareHandlersRef.current = handlers;
      }
      const handleProgress = (event: WorkflowProgress) => handlers.onProgress?.(event);
      workflow.on("progress", handleProgress);
      // Only a run carries a signal. It stages its files first when a patch was switched off, for example.
      // Its cancel aborts the workflow's active step, so check between the steps too.
      const { signal } = snapshot.options;
      const abortStaging = () => workflow.abort(signal?.reason);
      signal?.addEventListener("abort", abortStaging, { once: true });
      let staged = false;
      try {
        throwIfAborted(signal);
        const baseSettings = createBaseApplyWorkflowSettings(snapshot.options, props.threads);
        const executionSettingsKey = createWorkflowSettingsKey(baseSettings);
        const preparationSettingsKey = createWorkflowPreparationSettingsKey(baseSettings);
        const previousSync = workflowSyncRef.current;
        const executionSettingsChanged = previousSync.executionSettingsKey !== executionSettingsKey;
        const preparationSettingsChanged = previousSync.preparationSettingsKey !== preparationSettingsKey;
        const inputsChanged =
          forceInputWorkflowRefreshRef.current ||
          preparationSettingsChanged ||
          !sameBinarySourceLists(previousSync.inputs, snapshot.inputs);
        const snapshotPatches = toWorkflowPatches(snapshot.patches);
        const workflowPatchSources = workflow.getPatchSources().filter(isReactBinarySource);
        const workflowPatchesChanged = !sameBinarySourceLists(workflowPatchSources, previousSync.patches);
        const patchesChanged =
          forcePatchWorkflowRefreshRef.current ||
          preparationSettingsChanged ||
          !sameBinarySourceLists(previousSync.patches, snapshotPatches) ||
          workflowPatchesChanged;
        // Appending patches keeps the existing prefix staged in the workflow (and OPFS).
        // Only the new tail needs addPatch, so skip the clear-and-re-add of everything.
        const previousPatches = previousSync.patches;
        const patchesAppended = arePatchesAppended({
          forcePatchWorkflowRefresh: forcePatchWorkflowRefreshRef.current,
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
          forcePatchWorkflowRefresh: forcePatchWorkflowRefreshRef.current,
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
        await setWorkflowSettingsIfChanged({ baseSettings, changed: executionSettingsChanged, snapshot, workflow });
        await workflow.setDefaultPatchBasis(snapshot.defaultPatchBasis ?? "auto");
        if (patchesChanged && !patchesAppended && singleReplaceIndex < 0) {
          emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow clearPatches start");
          await workflow.clearPatches();
          emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow clearPatches finish");
        }
        throwIfAborted(signal);
        // Start the input operation but DON'T await it yet. addPatch fires its archive extraction
        // eagerly (outside the controller's mutation queue), so leaving setInput un-awaited lets the
        // ROM-archive extraction and the patch-archive extraction run at the same time instead of one
        // after the other. setInput is still *called* before the patches below, so its mutation body is
        // enqueued first and every patch's readiness still evaluates against a fully staged input.
        let inputPromise: Promise<void> | null = null;
        // The ROMs the workflow holds after this pass. A replaced ROM is not staged, or its staging is
        // cancelled; its patches still are, because an unchanged patch is not staged again.
        let syncedInputs = snapshot.inputs;
        if (!inputsChanged) {
          emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow input skipped", {
            reason: "unchanged",
          });
        } else if (snapshot.inputs.length && isInputSuperseded(snapshot)) {
          syncedInputs = previousSync.inputs;
          emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow input skipped", { reason: "superseded" });
        } else if (snapshot.inputs.length) {
          emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow setInput start", {
            inputCount: snapshot.inputs.length,
          });
          const queuedInputsChange = queuedInputsChangeRef.current;
          inputPromise = workflow
            // Surface the ROM row's done state (clear "checksumming" + populate checksums) the moment
            // the input is checksummed, before the patch (re)validation inside setInput runs - that
            // validation is a patch concern and reports only on the patch row.
            .setInput(snapshot.inputs, {
              appendSidecarPatches: mode === "create",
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
                syncedInputs = [];
                return;
              }
              if (getErrorCode(error) !== "WORKFLOW_SELECTION_SKIPPED") throw error;
            });
        } else {
          emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow clearInput start");
          inputPromise = workflow.clearInput().then(() => {
            emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow clearInput finish");
          });
        }

        // Fire every addPatch synchronously (no await between iterations) so each source's staging - the
        // archive extraction inside stageSource - starts at once, overlapping the input extraction above
        // and any sibling patch. The controller still applies each patch's readiness through its
        // serialized mutation queue in call order (after setInput's), so order/state is preserved; only
        // the heavy extraction now runs concurrently. A single in-place replace swaps just its one slot
        // (replacePatchAt) so the untouched patches keep their staged state + cached verdicts.
        const settlePatchMutation = (mutation: Promise<void>) =>
          mutation
            .catch((error) => {
              if (getErrorCode(error) !== "WORKFLOW_SELECTION_SKIPPED") throw error;
            })
            .finally(() => {
              handlers.onPatchState?.(workflow.getPatches());
            });
        const buildPatchAdditions = () => {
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
        const patchAdditions = buildPatchAdditions();

        // A patch dropped while the ROM loads gets a pass of its own, which starts only after this one. Read
        // it now, so an archive asks for its pick right away instead of when the ROM is done. A pass for other
        // ROMs is left alone: it cancels this one, so it does not wait long.
        if (inputPromise && handlers.selection?.promptPatchSelection !== false) {
          stageQueuedPatchesRef.current = () => {
            if (workflowHandle.peek() !== workflow) return;
            const known = new Set(snapshotPatches);
            const queued = [...queuedStagePassesRef.current]
              .filter(
                ({ inputs, options }) =>
                  sameBinarySourceLists(inputs, snapshot.inputs) &&
                  createWorkflowPreparationSettingsKey(createBaseApplyWorkflowSettings(options, props.threads)) ===
                    preparationSettingsKey,
              )
              .flatMap(({ patches }) => toWorkflowPatches(patches));
            workflow.stagePatchesAhead?.(queued.filter((patch) => !known.has(patch)));
          };
          stageQueuedPatchesRef.current();
        }

        // Await the input first so its state is emitted before the patches', matching the previous order
        // of UI updates; the heavy extraction already overlapped above. On input failure, drain the
        // concurrently-fired patch promises before surfacing the error so none leak as unhandled.
        if (inputPromise) {
          try {
            await inputPromise;
          } catch (inputError) {
            await Promise.allSettled(patchAdditions);
            throw inputError;
          } finally {
            stageQueuedPatchesRef.current = null;
          }
          handlers.onInputState?.(workflow.getInput());
          emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow input state emitted", {
            input: workflow.getInput(),
          });
        }
        if (patchAdditions.length) {
          const settled = await Promise.allSettled(patchAdditions);
          const firstFailure = settled.find((result): result is PromiseRejectedResult => result.status === "rejected");
          if (firstFailure) throw firstFailure.reason;
        }

        // A clear-and-re-add rebuilt every stage with default options - replay the
        // session's per-patch user options (header/PPF-undo/checks) so a filtered
        // run doesn't silently drop them. A single in-place replace keeps every
        // untouched stage (and its options), and the swapped slot is a fresh patch,
        // so there is nothing to replay.
        if (patchesChanged && !patchesAppended && singleReplaceIndex < 0 && snapshot.patchOptions?.length) {
          const stagedCount = workflow.getPatches().length;
          for (const [index, option] of snapshot.patchOptions.entries()) {
            if (index >= stagedCount) break;
            if (!(option && Object.keys(option).length)) continue;
            await workflow.setPatchOption(index, option);
          }
        }

        await syncWorkflowOutputOverrides(workflow, snapshot, baseSettings, executionSettingsChanged, {
          baseSettingsApplied: executionSettingsChanged,
          force: patchesChanged,
        });
        for (const [archive, picked] of workflow.getPickedPatchSources?.() ?? []) {
          if (
            isReactBinarySource(archive) &&
            isReactBinarySource(picked) &&
            currentPatchesRef.current.includes(archive)
          )
            pickedPatchesRef.current.set(archive, picked);
        }
        workflowSyncRef.current = {
          executionSettingsKey,
          inputs: syncedInputs.slice(),
          patches: toWorkflowPatches(snapshot.patches),
          preparationSettingsKey,
        };
        workflowSnapshotStore.setOutputSourceKey(getOutputSourceKey(snapshot.inputs, snapshot.patches));
        if (snapshot.inputs.length && syncedInputs === snapshot.inputs) forceInputWorkflowRefreshRef.current = false;
        forcePatchWorkflowRefreshRef.current = false;
        staged = true;
        signal?.removeEventListener("abort", abortStaging);

        const input = workflow.getInput();
        const patches = workflow.getPatches();
        weaveSourcesRef.current = workflow.getWeaveExportSources();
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

        return await callback({
          checksums,
          input,
          patches,
          workflow,
        });
      } catch (error) {
        if (!staged && signal?.aborted) {
          restageOnRunRef.current = true;
          forcePatchWorkflowRefreshRef.current = true;
          if (!workflow.getInput()) forceInputWorkflowRefreshRef.current = true;
        }
        const normalized = error instanceof Error ? error : new Error(String(error));
        if (
          (normalized as Error & { code?: string }).code === "INVALID_INPUT" &&
          snapshot.inputs.length > 1 &&
          snapshot.patches.length > 0
        ) {
          throw createWorkflowFormError("AMBIGUOUS_SELECTION", "Patch target selection is required");
        }
        throw normalized;
      } finally {
        emitApplyWorkflowTrace(snapshot.options, "prepareWorkflow cleanup");
        prepareHandlersRef.current = null;
        workflow.off("progress", handleProgress);
        signal?.removeEventListener("abort", abortStaging);
      }
    },
    [
      getWorkflow,
      isInputSuperseded,
      mode,
      props.threads,
      syncSelectionRefs,
      syncWorkflowOutputOverrides,
      toWorkflowPatches,
      workflowHandle,
      workflowSnapshotStore,
    ],
  );

  const enforcedWeaveRomExpectation = useCallback(
    () => (weaveRomEnforcedRef.current ? weaveRomExpectation(activeWeaveSessionRef.current) : undefined),
    [],
  );

  const withPreparedWorkflow = useCallback(
    <TValue,>(
      snapshot: ApplyWorkflowSessionInput,
      handlers: ApplyWorkflowPrepareHandlers,
      callback: (prepared: {
        checksums: Record<string, string> | null;
        input: ApplyWorkflowInputState | null;
        patches: ApplyWorkflowPatchState[];
        workflow: ApplyWorkflow;
      }) => Promise<TValue>,
    ): Promise<TValue> => {
      emitApplyWorkflowTrace(snapshot.options, "withPreparedWorkflow queued", {
        inputCount: snapshot.inputs.length,
        patchCount: snapshot.patches.length,
      });
      noteQueuedInputs(snapshot);
      return queueMutation(() => prepareWorkflow(snapshot, handlers, callback));
    },
    [noteQueuedInputs, prepareWorkflow, queueMutation],
  );

  // The session fires ROM and patch staging in the same tick (its coalescing window). Batch those
  // calls into ONE prepareWorkflow pass so the input and every patch extract concurrently (the pass
  // fans out setInput + addPatch) while BOTH buckets keep live progress - progress is emitted once
  // and routed by role below. Each caller still resolves with its own staged infos.
  const stageBatchRef = useRef<{
    members: StageBatchMember[];
    snapshot: ApplyWorkflowSessionInput | null;
    scheduled: boolean;
  }>({ members: [], scheduled: false, snapshot: null });

  const flushStageBatch = useCallback(() => {
    const batch = stageBatchRef.current;
    const { members, snapshot } = batch;
    stageBatchRef.current = { members: [], scheduled: false, snapshot: null };
    if (!(members.length && snapshot)) return;
    const mergedHandlers: ApplyWorkflowPrepareHandlers = {
      onChecksumReady: (state) => {
        for (const member of members) member.handlers.onChecksumReady?.(state);
      },
      onInputPrepared: (state) => {
        for (const member of members) member.handlers.onInputPrepared?.(state);
      },
      onInputState: (state) => {
        for (const member of members) member.handlers.onInputState?.(state);
      },
      onProgress: (event) => {
        // Emit once, then fan the typed progress out to whichever buckets are staging, by role.
        const { progressEvent, workflowProgress } = emitWorkflowProgress(event);
        // A patch finished its eager parse while the ROM is still staging (the controller emits this
        // "awaiting input" event the moment the patch is read, before its queued addPatch mutation).
        // Reveal the parsed info now so the card leaves "Reading…" independent of the ROM, and DON'T
        // route it as progress - that would keep the card busy. The deferred dry-run flips the card to
        // "Verifying…" once the ROM lands.
        if (
          workflowProgress.role === "patch" &&
          workflowProgress.stage === "verify" &&
          workflowProgress.id.endsWith(":patch-awaiting-input")
        ) {
          const order = Number(workflowProgress.details?.order);
          const activeWorkflow = workflowHandle.peek();
          const info =
            Number.isInteger(order) && activeWorkflow
              ? buildEagerPatchStageInfo(activeWorkflow, snapshot, order)
              : null;
          // Only reveal (and swallow this "waiting" event) once the patch is parsed. If it isn't yet,
          // fall through so the event routes as normal patch progress and the card keeps "Reading…".
          if (info) {
            for (const member of members) member.handlers.onPatchStaged?.(info, order);
            return;
          }
        }
        for (const member of members) {
          if (workflowProgress.role === "input") member.handlers.onInputProgress?.(progressEvent);
          else if (workflowProgress.role === "patch") member.handlers.onPatchProgress?.(progressEvent);
        }
      },
      selection: {
        promptInputSelection: members.some((member) => member.handlers.selection?.promptInputSelection !== false),
        promptPatchSelection: members.some((member) => member.handlers.selection?.promptPatchSelection !== false),
      },
    };
    noteQueuedInputs(snapshot);
    queuedStagePassesRef.current.add(snapshot);
    void queueMutation(() => {
      queuedStagePassesRef.current.delete(snapshot);
      return prepareWorkflow(snapshot, mergedHandlers, async (prepared) => {
        for (const member of members) await member.run(prepared);
      });
    })
      .catch((error) => {
        for (const member of members) member.fail(error);
      })
      .finally(() => {
        queuedStagePassesRef.current.delete(snapshot);
        // A pass that failed early never added the patches that were read for it.
        workflowHandle.peek()?.discardPatchesStagedAhead?.(snapshot.patches);
      });
    stageQueuedPatchesRef.current?.();
  }, [emitWorkflowProgress, noteQueuedInputs, prepareWorkflow, queueMutation, workflowHandle]);

  const enqueueStageBatch = useCallback(
    <TValue,>(
      snapshot: ApplyWorkflowSessionInput,
      handlers: StageBatchHandlers,
      callback: (prepared: PreparedApplyWorkflow) => Promise<TValue>,
    ): Promise<TValue> =>
      new Promise<TValue>((resolve, reject) => {
        const batch = stageBatchRef.current;
        batch.members.push({
          fail: reject,
          handlers,
          run: async (prepared) => {
            try {
              resolve(await callback(prepared));
            } catch (error) {
              reject(error);
            }
          },
        });
        // Members coalesced in one tick share the same render's snapshot; keep the latest.
        batch.snapshot = snapshot;
        if (!batch.scheduled) {
          batch.scheduled = true;
          queueMicrotask(flushStageBatch);
        }
      }),
    [flushStageBatch],
  );

  const executePatchWorkflow = useCallback(
    async <TResult,>(
      rawInput: ApplyWorkflowSessionInput,
      run: (workflow: ApplyWorkflow) => Promise<TResult>,
      onProgress?: (event: WorkflowProgress) => void,
    ) => {
      // A run cancelled before it got here MUST NOT queue its old ROM over the one that replaced it.
      throwIfAborted(rawInput.options.signal);
      // Disabled patches never reach the workflow; the bench keeps their cards.
      // Their index-aligned run options travel with the kept patches so the
      // filtered re-stage can replay them onto its fresh stages.
      const patchIds = getPatchIds();
      const runOptions = rawInput.patches.map((_patch, index) => {
        const patchId = patchIds[index] || "";
        const meta = weaveMetaRef.current.get(patchId);
        const basis = meta?.basis;
        return {
          id: meta?.id || patchId,
          ...(meta?.input ? { input: meta.input } : {}),
          ...(meta?.target ? { target: meta.target } : {}),
          inputChecks: weaveCheckTokens(meta?.inputChecks) ?? memberLaneChecksRef.current.get(patchId),
          outputChecks: weaveCheckTokens(meta?.outputChecks),
          ...rawInput.patchOptions?.[index],
          ...(basis ? { basis } : {}),
        };
      });
      const enabled = runOptions.map((_option, index) => !disabledPatchIds.has(patchIds[index] || ""));
      // A disabled entry breaks its lane's chain, so later declared states no longer describe the bytes.
      const gatedChecks = gateWeaveChainChecks(
        runOptions.map((option, index) => ({
          ...option,
          enabled: enabled[index] ?? true,
          authoredInputChecks: !!weaveCheckTokens(weaveMetaRef.current.get(patchIds[index] || "")?.inputChecks),
        })),
      );
      for (const [index, option] of runOptions.entries()) Object.assign(option, gatedChecks[index]);
      // The final-output value (drawer or seeded) is a chain-output check too: it stands down with the
      // same chain-prefix gate on weave entries, as the CLI skips non-prefix output checks.
      const finalGate = gateWeaveChainChecks(
        runOptions.map((option, index) => ({
          ...option,
          enabled: enabled[index] ?? true,
          authoredInputChecks: false,
          inputChecks: undefined,
          outputChecks: "x",
        })),
      );
      for (const [index, option] of runOptions.entries()) {
        if (
          option.validateOutputChecksum &&
          weaveMetaRef.current.has(patchIds[index] || "") &&
          !finalGate[index]?.outputChecks
        )
          option.validateOutputChecksum = "";
      }
      const dependencyError = validatePatchDependencies(
        runOptions.map((option, index) => ({
          id: option.id || `patch-${index + 1}`,
          input: option.input,
          target: option.target,
          enabled: enabled[index] ?? true,
        })),
      );
      if (dependencyError) throw new Error(dependencyError);
      const filteredRun = filterEnabledPatchRun(rawInput.patches, runOptions);
      const disabled = rawInput.patches.map((_, index) => disabledPatchIds.has(patchIds[index] || ""));
      const overrides = patchInputOverridesForRuntime({
        disabled,
        mode: patchInputBasis,
        overrides: runOptions.map((option) => option.basis),
      });
      const input: ApplyWorkflowSessionInput = {
        ...rawInput,
        ...filteredRun,
        defaultPatchBasis: patchInputBasis,
        ...(overrides
          ? {
              patchOptions: overrides
                .filter((_, index) => !disabled[index])
                .map((basis, index) => ({
                  ...filteredRun.patchOptions?.[index],
                  ...(basis === "auto" ? {} : { basis }),
                })),
            }
          : {}),
      };
      const runPreparedWorkflow = async ({
        input: stagedInput,
        workflow,
      }: {
        input: ApplyWorkflowInputState | null;
        patches: ApplyWorkflowPatchState[];
        workflow: ApplyWorkflow;
      }) => {
        // A run cancelled while its ROM staged MUST report the cancel, not the ROM it is now missing.
        throwIfAborted(input.options.signal);
        for (const [index, option] of (input.patchOptions || []).entries()) {
          await workflow.setPatchOption(index, {
            id: option.id,
            input: option.input,
            ...(option.target ? { target: option.target } : {}),
            inputChecks: option.inputChecks,
            outputChecks: option.outputChecks,
          });
        }
        const readinessError = getWorkflowReadinessError(workflow.getInput() || stagedInput, workflow.getPatches());
        if (readinessError) throw readinessError;
        const abortSignal = input.options.signal;
        throwIfAborted(abortSignal);
        const abortWorkflow = () => workflow.abort(abortSignal?.reason);
        abortSignal?.addEventListener("abort", abortWorkflow, { once: true });
        try {
          workflow.setWeaveRom?.(enforcedWeaveRomExpectation());
          const selectedCheats = selectedCheatsRef.current;
          workflow.setCheats?.(
            selectedCheats.filter((record) => cheatDelivery(record) === "rom").map(({ record }) => record),
            selectedCheats.flatMap((record, index) =>
              cheatDelivery(record) === "rom" ? [selectedCheatPositionsRef.current[index] ?? 0] : [],
            ),
          );
          return await run(workflow);
        } finally {
          abortSignal?.removeEventListener("abort", abortWorkflow);
        }
      };

      noteQueuedInputs(input);
      return queueMutation(async () => {
        syncSelectionRefs(input);
        const baseSettings = createBaseApplyWorkflowSettings(input.options, threads);
        const executionSettingsKey = createWorkflowSettingsKey(baseSettings);
        const preparationSettingsKey = createWorkflowPreparationSettingsKey(baseSettings);
        const previousSync = workflowSyncRef.current;
        const workflow = workflowHandle.peek();
        const workflowPrepared =
          !!workflow &&
          previousSync.preparationSettingsKey === preparationSettingsKey &&
          sameBinarySourceLists(previousSync.inputs, input.inputs) &&
          sameBinarySourceLists(previousSync.patches, toWorkflowPatches(input.patches)) &&
          !forcePatchWorkflowRefreshRef.current;
        if (!(workflowPrepared && workflow)) {
          return prepareWorkflow(
            input,
            {
              onProgress: (event) => {
                emitWorkflowProgress(event, input.options.onProgress);
                onProgress?.(event);
              },
            },
            runPreparedWorkflow,
          );
        }

        prepareHandlersRef.current = {
          onProgress: (event) => {
            emitWorkflowProgress(event, input.options.onProgress);
            onProgress?.(event);
          },
        };
        const handleProgress = (event: WorkflowProgress) => prepareHandlersRef.current?.onProgress?.(event);
        workflow.on("progress", handleProgress);
        try {
          const executionSettingsChanged = previousSync.executionSettingsKey !== executionSettingsKey;
          await syncWorkflowOutputOverrides(workflow, input, baseSettings, executionSettingsChanged);
          if (executionSettingsChanged) {
            workflowSyncRef.current = {
              ...previousSync,
              executionSettingsKey,
            };
          }
          return await runPreparedWorkflow({
            input: workflow.getInput(),
            patches: workflow.getPatches(),
            workflow,
          });
        } finally {
          prepareHandlersRef.current = null;
          workflow.off("progress", handleProgress);
        }
      });
    },
    [
      disabledPatchIds,
      emitWorkflowProgress,
      enforcedWeaveRomExpectation,
      noteQueuedInputs,
      threads,
      queueMutation,
      syncSelectionRefs,
      syncWorkflowOutputOverrides,
      toWorkflowPatches,
      prepareWorkflow,
      filterEnabledPatchRun,
      getPatchIds,
      memberLaneChecksRef,
      patchInputBasis,
      workflowHandle,
    ],
  );

  const applyPatches = useCallback(
    (input: ApplyWorkflowSessionInput) =>
      executePatchWorkflow(input, async (workflow) => {
        setCompletedOutput(null);
        setCompletedCheats(undefined);
        const result = (await workflow.run()) as BrowserApplyResult;
        handleApplyComplete(result);
        return normalizeApplyResult(result);
      }),
    [executePatchWorkflow, handleApplyComplete],
  );

  const downloadOutput = useCallback(
    (result: ApplyWorkflowResult, fileName?: string, options?: { interactive?: boolean }) => {
      if (typeof window === "undefined") return undefined;
      const destination =
        fileName || options?.interactive ? { fileName, interactive: options?.interactive } : undefined;
      return result.output.saveAs?.(destination);
    },
    [],
  );

  const stageInput = useCallback(
    async (
      input: ApplyWorkflowSessionInput,
      handlers: {
        onChecksum: (info: {
          archiveName?: string;
          checksums?: Record<string, string>;
          checksumVariants?: ApplyWorkflowInputState["checksumVariants"];
          decompressionTimeMs?: number;
          fileName?: string;
          romProbe?: ApplyWorkflowInputState["romProbe"];
          size?: number;
          sourceSize?: number;
          wasDecompressed?: boolean;
        }) => void;
        onImplicitPatches?: (patches: BinarySource[], infos?: Array<StagedInputInfo | null | undefined>) => void;
        onPrepared?: (infos: StagedInputInfo[]) => void;
        onProgress: (event: ProgressEvent) => void;
        onState: (info: {
          archiveName?: string;
          checksums?: Record<string, string>;
          checksumVariants?: ApplyWorkflowInputState["checksumVariants"];
          decompressionTimeMs?: number;
          fileName?: string;
          romProbe?: ApplyWorkflowInputState["romProbe"];
          size?: number;
          sourceSize?: number;
          wasDecompressed?: boolean;
        }) => void;
      },
    ) => {
      emitApplyWorkflowTrace(input.options, "stageInput callback start", {
        inputCount: input.inputs.length,
        inputs: summarizeApplyWorkflowSources(input.inputs, "Input"),
      });
      return enqueueStageBatch(
        input,
        {
          onChecksumReady: (state) => {
            for (const info of toStagedInputInfos(state, input.inputs)) {
              if (info) handlers.onChecksum(info);
            }
          },
          onInputPrepared: (state) => {
            handlers.onPrepared?.(toStagedInputInfos(state, input.inputs));
          },
          onInputProgress: handlers.onProgress,
          onInputState: (state) => {
            for (const info of toStagedInputInfos(state, input.inputs)) {
              if (info) handlers.onState(info);
            }
          },
        },
        async ({ input: stagedInput, workflow }) => {
          preparedWorkflowRef.current = workflow;
          weaveSourcesRef.current = workflow.getWeaveExportSources();
          const infos = toStagedInputInfos(stagedInput, input.inputs);
          if (mode === "create" || !input.patches.length) {
            const implicitPatchSources = toListedPatches(workflow.getPatchSources().filter(isReactBinarySource));
            if (implicitPatchSources.length) {
              const buildInfo = createPatchStageInfoMapper(infos);
              const implicitPatchInfos = workflow
                .getPatches()
                .map((patch, index) =>
                  buildInfo(
                    patch,
                    index,
                    getReactBinarySourceFileName(implicitPatchSources[index] || null, `Patch ${index + 1}`),
                  ),
                );
              handlers.onImplicitPatches?.(implicitPatchSources, implicitPatchInfos);
            }
          }
          emitApplyWorkflowTrace(input.options, "stageInput callback finish", {
            infoCount: infos.length,
            infos,
            inputStatus: stagedInput?.status,
          });
          return infos;
        },
      );
    },
    [enqueueStageBatch, mode, toListedPatches],
  );

  const stagePatches = useCallback(
    async (
      input: ApplyWorkflowSessionInput,
      handlers: {
        onImplicitPatches?: (patches: BinarySource[], infos: PatchStageInfo[]) => void;
        onPatchStaged?: (info: PatchStageInfo, order: number) => void;
        onProgress: (event: ProgressEvent) => void;
      },
    ) => {
      const originalNames = input.patches.map((patch, index) =>
        getReactBinarySourceFileName(patch, `Patch ${index + 1}`),
      );
      return enqueueStageBatch(
        input,
        {
          onPatchProgress: handlers.onProgress,
          onPatchStaged: handlers.onPatchStaged,
          selection: {
            promptInputSelection: false,
            promptPatchSelection: true,
          },
        },
        async ({ input: stagedInput, patches, workflow }) => {
          preparedWorkflowRef.current = workflow;
          weaveSourcesRef.current = workflow.getWeaveExportSources();
          const buildInfo = createPatchStageInfoMapper(toStagedInputInfos(stagedInput, input.inputs));
          // A nested patch archive with several patches fans out into N independent leaf sources;
          // surface them so React grows its patch stack instead of showing only the dropped archive.
          const fannedPatchSources = workflow.getPatchSources().filter(isReactBinarySource);
          if (fannedPatchSources.length > input.patches.length && handlers.onImplicitPatches) {
            // The workflow already owns these selected leaf stages. Adopt their sources in the sync
            // snapshot before React renders the expanded stack, so that render reuses the stages
            // instead of clearing them and extracting every selected archive entry a second time.
            workflowSyncRef.current = {
              ...workflowSyncRef.current,
              patches: fannedPatchSources.slice(),
            };
            const listedPatches = toListedPatches(fannedPatchSources);
            const fannedInfos = patches.map((patch, index) =>
              buildInfo(patch, index, getReactBinarySourceFileName(listedPatches[index] || null, `Patch ${index + 1}`)),
            );
            handlers.onImplicitPatches(listedPatches, fannedInfos);
            return fannedInfos;
          }
          return patches.map((patch, index) => buildInfo(patch, index, originalNames[index] || `Patch ${index + 1}`));
        },
      );
    },
    [enqueueStageBatch, toListedPatches],
  );

  // The deep dry-run validation is deferred out of staging so the patch card can render its info +
  // cheap preflight verdict instantly; this pass runs it afterward (silently - no progress) and
  // resolves with the refreshed infos now carrying the dry-run verdict.
  const validationPassRef = useRef(0);
  const validatePatches = useCallback(
    async (
      input: ApplyWorkflowSessionInput,
      // Fires once with the pre-validation infos (target resolved, verdict pending → the card reads
      // "Verifying…") before the deep dry-run runs - so a patch dropped before its ROM shows the
      // verifying state the moment the ROM lands, not only the final verdict.
      onVerifying?: (infos: Array<ReturnType<typeof toPatchStageInfo>>) => void,
    ) => {
      const pass = ++validationPassRef.current;
      const originalNames = input.patches.map((patch, index) =>
        getReactBinarySourceFileName(patch, `Patch ${index + 1}`),
      );
      return withPreparedWorkflow(
        input,
        {
          // Fully silent: the deep dry-run must not surface any progress (patch-row *or* the global
          // workflow bar via `props.onProgress`) - the card already reads as settled and only its
          // verdict should change when validation lands.
          onProgress: () => undefined,
          selection: {
            promptInputSelection: false,
            promptPatchSelection: false,
          },
        },
        async ({ input: stagedInput, workflow }) => {
          const buildInfo = createPatchStageInfoMapper(toStagedInputInfos(stagedInput, input.inputs));
          const buildInfos = () => {
            const patchSources = workflow.getPatchSources().filter(isReactBinarySource);
            return workflow.getPatches().map((patch, index) => {
              const fileName = getReactBinarySourceFileName(
                patchSources[index] || null,
                originalNames[index] || `Patch ${index + 1}`,
              );
              return buildInfo(patch, index, fileName);
            });
          };
          // A newer pass is queued behind this one, such as after quick On/Off clicks. It checks the
          // current list, and this one's verdicts would be dropped.
          if (validationPassRef.current !== pass) return buildInfos();
          onVerifying?.(buildInfos());
          // Toggled-off patches are excluded from the run, so skip their deep dry-run too. Every
          // enablement change dispatches a fresh plan pass before the next manual Apply.
          const disabledIndexes = getDisabledPatchIndexes(input.patches);
          emitApplyFormInputTrace("patch validation start", {
            disabledIndexes: [...disabledIndexes],
            patchCount: workflow.getPatches().length,
            sources: summarizeApplyWorkflowSources(workflow.getPatchSources().filter(isReactBinarySource), "Patch"),
          });
          await workflow.validatePatches({
            chainMeta: buildChainMeta(input.patches),
            defaultPatchBasis: patchInputBasis,
            disabledIndexes,
            skipWeaveRomHash: isInputSuperseded(input),
            weaveRom: enforcedWeaveRomExpectation(),
          });
          return buildInfos();
        },
      );
    },
    [
      buildChainMeta,
      emitApplyFormInputTrace,
      enforcedWeaveRomExpectation,
      getDisabledPatchIndexes,
      isInputSuperseded,
      patchInputBasis,
      withPreparedWorkflow,
    ],
  );

  const setPatchTarget = useCallback(
    async (input: ApplyWorkflowSessionInput, patchIndex: number, targetInputId: string) => {
      const originalNames = input.patches.map((patch, index) =>
        getReactBinarySourceFileName(patch, `Patch ${index + 1}`),
      );
      return withPreparedWorkflow(
        input,
        {
          selection: {
            promptInputSelection: false,
            promptPatchSelection: false,
          },
        },
        async ({ input: stagedInput, workflow }) => {
          await workflow.setPatchTarget(patchIndex, targetInputId || "auto");
          const refreshedInput = workflow.getInput();
          const refreshedPatches = workflow.getPatches();
          const buildInfo = createPatchStageInfoMapper(toStagedInputInfos(refreshedInput || stagedInput, input.inputs));
          return refreshedPatches.map((patch, index) =>
            buildInfo(patch, index, originalNames[index] || `Patch ${index + 1}`),
          );
        },
      );
    },
    [withPreparedWorkflow],
  );

  const setPatchOption = useCallback(
    async (
      input: ApplyWorkflowSessionInput,
      patchIndex: number,
      option: {
        id?: string;
        input?: ParsedWeavePatchInput;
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
      const originalNames = input.patches.map((patch, index) =>
        getReactBinarySourceFileName(patch, `Patch ${index + 1}`),
      );
      const { revalidate, ...patchOption } = option;
      return withPreparedWorkflow(
        input,
        {
          selection: {
            promptInputSelection: false,
            promptPatchSelection: false,
          },
        },
        async ({ input: stagedInput, workflow }) => {
          emitApplyFormInputTrace("patch option update start", {
            patchIndex,
            patchCount: workflow.getPatches().length,
            revalidate: !!revalidate,
            sources: summarizeApplyWorkflowSources(workflow.getPatchSources().filter(isReactBinarySource), "Patch"),
          });
          await workflow.setPatchOption(patchIndex, patchOption);
          // A user edit changed what the run verifies (header bytes / expected
          // checks): rerun the deep validation - patches whose validation key is
          // unchanged short-circuit, the affected one re-verifies. Programmatic
          // seeding (weave sessions) skips this; the staging-completion pass
          // validates those on its own schedule.
          if (revalidate) {
            await workflow.validatePatches({
              chainMeta: buildChainMeta(input.patches),
              defaultPatchBasis: patchInputBasisRef.current,
              disabledIndexes: getDisabledPatchIndexes(input.patches),
              skipWeaveRomHash: isInputSuperseded(input),
              weaveRom: enforcedWeaveRomExpectation(),
            });
          }
          const refreshedInput = workflow.getInput();
          const refreshedPatches = workflow.getPatches();
          const buildInfo = createPatchStageInfoMapper(toStagedInputInfos(refreshedInput || stagedInput, input.inputs));
          return refreshedPatches.map((patch, index) =>
            buildInfo(patch, index, originalNames[index] || `Patch ${index + 1}`),
          );
        },
      );
    },
    [
      buildChainMeta,
      emitApplyFormInputTrace,
      enforcedWeaveRomExpectation,
      getDisabledPatchIndexes,
      isInputSuperseded,
      withPreparedWorkflow,
    ],
  );

  const hasRequestedPatches = expectedWorkflowPatchCountRef.current > 0;
  const requestedPatchesSettled = hasRequestedPatches
    ? workflowSnapshot.patchCount === expectedWorkflowPatchCountRef.current
    : workflowSnapshot.ready;
  const workflowOutputReady =
    !!preStageOutputEstimate &&
    workflowSnapshot.inputReady &&
    workflowSnapshot.outputSourceKey === preStageOutputEstimate.sourceKey &&
    requestedPatchesSettled;
  const resolvedOutputCompression = workflowOutputReady
    ? workflowSnapshot.outputCompression
    : preStageOutputEstimate?.compression;
  const resolvedOutputName = workflowOutputReady ? workflowSnapshot.outputName : (preStageOutputEstimate?.name ?? "");
  const resolvedOutputNameKey = workflowOutputReady
    ? workflowSnapshot.outputSourceKey
    : (preStageOutputEstimate?.sourceKey ?? "");
  const applyReady =
    restageOnRunRef.current ||
    (workflowSnapshot.ready &&
      (!expectedWorkflowPatchCountRef.current ||
        workflowSnapshot.patchCount === expectedWorkflowPatchCountRef.current));

  const {
    localUiController,
    localStackController,
    localOutputController,
    localNoticeController,
    getRunInput,
    canStartApply,
  } = useLocalApplyPatchFormSession({
    ...propsWithSettings,
    disabled: props.disabled || creatingCombined,
    applyPatches,
    applyReady: applyReady && !weaveDefaultsPending,
    applyDisabled: weaveDefaultsPending,
    applyValidationError,
    defaultPatchBasis: patchInputBasis,
    disabledPatchIds,
    downloadOutput,
    getPatchSlotIds: getPatchIds,
    onApplyComplete: () => undefined,
    onInputsChange: handleLocalInputsChange,
    onPatchesChange: handleLocalPatchesChange,
    resolvedOutputCompression,
    resolvedOutputName,
    resolvedOutputNameKey,
    cheatNames,
    setPatchOption,
    setPatchTarget,
    stageInput: props.active === false ? undefined : stageInput,
    stagePatches: props.active === false ? undefined : stagePatches,
    validatePatches: props.active === false ? undefined : validatePatches,
  });
  const resolvedUiController = localUiController;
  const resolvedStackController = localStackController;
  const resolvedOutputController = localOutputController;
  const outputState = useSyncExternalStore(
    resolvedOutputController.subscribe,
    resolvedOutputController.getState,
    resolvedOutputController.getState,
  );
  weaveControllersRef.current = { output: resolvedOutputController, patchStack: resolvedStackController };

  const { cheatRom, classifyDatabaseCheats, classifyManualCode, handleCheatSelection, saveCheatsAsPatch } =
    useApplyCheats({
      mutationQueueRef,
      preparedWorkflowRef,
      resolvedAssetBaseUrl,
      resolvedUiController,
      selectedCheatPositionsRef,
      selectedCheatWeavePositionsRef,
      selectedCheatsRef,
      setCheatConflictMessage,
      setCheatNames,
      setCheatsOn,
      setCompletedCheats,
      setCompletedOutput,
      workflowHandle,
    });
  const practiceCheatCatalog = practiceCheatSample ? getPracticeCheatCatalog(cheatRom?.checksums) : {};

  const runInput = getRunInput();
  const currentRom = runInput.inputs[0];
  const [pack, setPack] = useState<{ rom: typeof currentRom; session: typeof activeWeaveSession; files: File[] }>();
  const packMatches = pack && pack.rom === currentRom && pack.session === activeWeaveSession;
  const msu1Files = packMatches ? pack.files : activeWeaveSession?.msu1Files;
  useEffect(() => {
    if (pack && !packMatches) setPack(undefined);
  }, [pack, packMatches]);
  const combinedRevision = JSON.stringify({
    inputs: getBinarySourceListStableIds(runInput.inputs),
    patches: getBinarySourceListStableIds(runInput.patches),
    options: runInput.patchOptions,
    settings: runInput.options,
    disabled: [...disabledPatchIds],
    metadata: [...weaveMetaById],
    basis: patchInputBasis,
    cheats: selectedCheatsRef.current.map(({ record }) => record),
    positions: selectedCheatPositionsRef.current,
    weavePositions: selectedCheatWeavePositionsRef.current,
  });
  const combinedReady =
    canStartApply &&
    runInput.inputs.length === 1 &&
    (runInput.patches.some((_patch, index) => !disabledPatchIds.has(getPatchIds()[index] || "")) || cheatsOn);
  const { weaveExport, changeWeavePackage } = useApplyWeaveExport({
    weaveValidationError,
    msu1Files,
    getCheats: () =>
      selectedCheatsRef.current.flatMap((entry, index) =>
        cheatDelivery(entry) === "rom"
          ? [{ record: entry.record, position: selectedCheatWeavePositionsRef.current[index] ?? 0 }]
          : [],
      ),
    cheatsOn,
    getSessionSources: () =>
      withPreparedWorkflow(getRunInput(), {}, async ({ workflow }) => workflow.getWeaveExportSources()),
    sourcesRevision: combinedRevision,
    weaveMetaById,
    weaveSourcesRef,
    defaultWeaveContents,
    defaultWeaveFormat,
    disabledPatchIds,
    getPatchIds,
    mutationQueueRef,
    outputState,
    patchInputBasis,
    preparedWorkflowRef,
    props,
    resolvedOutputController,
    resolvedStackController,
    workflowHandle,
  });

  // Sticky until the patch list changes (reset in handleLocalPatchesChange and the weave hook).
  if (outputState.applyButton.loading) applyStartedRef.current = true;

  const combinedPatch = useCombinedPatch({
    revision: combinedRevision,
    name: outputState.displayFileName,
    ready: combinedReady,
    disabled: !!props.disabled || weaveExport.busy || outputState.applyButton.loading,
    patchType: props.patchType,
    defaultPatchType: props.defaultPatchType,
    onPatchTypeChange: props.onPatchTypeChange,
    romSize: workflowSnapshot.romSize,
    ...getEnabledPatchTargetSizes(
      workflowSnapshot.patchTargetSizes,
      getPatchIds(),
      disabledPatchIds,
      workflowSnapshot.patchFormats,
    ),
    settings: props.createSettings,
    onComplete: props.onCreateComplete,
    onError: props.onError,
    run: ({ settings, signal, onProgress }) => {
      const input = getRunInput();
      return executePatchWorkflow(
        { ...input, options: { ...input.options, signal } },
        (workflow) => workflow.createCombinedPatch(settings) as Promise<BrowserCreateResult>,
        onProgress,
      );
    },
  });
  useEffect(() => setCreatingCombined(combinedPatch.busy), [combinedPatch.busy]);
  const notifyBusy = props.onBusyChange;
  const anyJobBusy = combinedPatch.busy || weaveExport.busy || outputState.applyButton.loading;
  useEffect(() => {
    notifyBusy?.(anyJobBusy);
  }, [anyJobBusy, notifyBusy]);

  // Unified drop orchestration shared by the in-tab dropzone and the page-wide
  // forwarder: bare files stage immediately, archives show an instant placeholder
  // until their ROM-vs-patch bucket is classified.
  // A drop that cannot be read (malformed weave, missing patch file) is dropped from the bench;
  // keep its message on the page until the next drop so the user is not left with an empty state.
  const [dropError, setDropError] = useState<string | null>(null);
  const { onDrop: rawUnifiedDrop, pendingDrops } = useUnifiedApplyDrop(
    resolvedUiController,
    setLocalWeaveSession,
    (error) => {
      setDropError(formatCodedErrorForDisplay(error, localizer));
      props.onError?.(error);
    },
    selectFile,
    (rejection) => {
      const message = localizer.messageCount(
        rejection.kind === "splitWbfs" ? "ui.drop.splitWbfs" : "ui.drop.unsupportedPatch",
        rejection.names.length,
        { names: localizer.formatList(rejection.names) },
      );
      setDropError((current) => (current ? `${current} ${message}` : message));
    },
  );
  const handleUnifiedDrop: typeof rawUnifiedDrop = (...args) => {
    setDropError(null);
    rawUnifiedDrop(...args);
  };
  const [createRomChoice, setCreateRomChoice] = useState<File[] | null>(null);
  const handleUnifiedDropFiles = (files: File[], onSettled?: () => void) => {
    if (mode !== "create" || !props.onCreateRomDrop) {
      handleUnifiedDrop(files, undefined, undefined, onSettled);
      return;
    }
    void readDropEntries(files)
      .then((entries) => {
        const counts = countDropEntries(entries);
        if (
          counts.patches === 0 &&
          counts.weaves === 0 &&
          !entries.some((entry) => entry.hasPatches) &&
          counts.roms + counts.unknown > 0
        ) {
          if (files.length !== 1) {
            props.onCreateRomDrop?.(files);
            onSettled?.();
            return;
          }
          if (!props.inputs?.length) {
            handleUnifiedDrop(files, undefined, undefined, onSettled);
            return;
          }
          // Over an existing Original, one ROM could replace it or become the Modified ROM, so ask.
          setCreateRomChoice(files);
          onSettled?.();
          return;
        }
        handleUnifiedDrop(files, undefined, undefined, onSettled);
      })
      .catch((error) => {
        props.onError?.(error instanceof Error ? error : new Error(String(error)));
        onSettled?.();
      });
  };

  // Forward a page-level drop (dragging anywhere on the page) to the same unified
  // drop handler so the whole tab is a drop target, not just the dropzone box.
  const handledPageDropIdRef = useRef<number | null>(null);
  usePageDropForwarder(
    props.active === false ? null : props.pageDrop,
    (files) =>
      new Promise<void>((resolve) => {
        const linkedRom = props.pageDrop?.linkedRom;
        if (linkedRom) handleUnifiedDrop(files, undefined, undefined, resolve, linkedRom);
        else handleUnifiedDropFiles(files, resolve);
      }),
    handledPageDropIdRef,
  );

  handleSelectionCancelledRef.current = (request) => {
    const normalizedSourceName = request.sourceName.trim().toLowerCase();
    if (request.role === "patch") {
      const items = resolvedStackController.getState().items;
      const matchingIndex = items.findIndex((item) =>
        [item.fileName, item.archiveFileName].some((value) => value.trim().toLowerCase() === normalizedSourceName),
      );
      const removeIndex = matchingIndex >= 0 ? matchingIndex : items.length - 1;
      if (removeIndex >= 0) resolvedStackController.removeItem(removeIndex);
      return;
    }
    if (request.role !== "input") return;
    const romInputs = resolvedUiController.getState().romInputs;
    const matchingInput = romInputs.find((entry) =>
      [entry.info.fileName, entry.info.archiveName].some(
        (value) => value.trim().toLowerCase() === normalizedSourceName,
      ),
    );
    const fallbackInput = romInputs.at(-1);
    const removeId = matchingInput?.id || fallbackInput?.id;
    if (removeId) resolvedUiController.removeRomInput?.(removeId);
  };

  const applyActionEnabled =
    canApplySelection({ patchCount: currentPatchNames.length, enabledPatchCount, cheatsPresent, cheatsOn }) &&
    isApplyButtonActionable(outputState.applyButton) &&
    !outputState.applyButton.loading &&
    !outputState.pendingDownloadFileName;
  const downloadActionEnabled =
    !(outputState.applyButton.disabled || outputState.applyButton.loading) && !!outputState.pendingDownloadFileName;
  const cancelActionEnabled = anyJobBusy;
  const createActionEnabled = combinedReady && !anyJobBusy && !props.disabled;
  const agentView = { create: "creator", weave: "weave", apply: "patcher" } as const;
  useAgentWorkflow(
    agentView[mode],
    {
      getState: () => {
        const uiState = resolvedUiController.getState();
        const stackState = resolvedStackController.getState();
        return {
          mode,
          sources: lastInputsRef.current.map(describeAgentSource),
          patches: currentPatchesRef.current.map((source, index) => ({
            ...describeAgentSource(source),
            enabled: !disabledPatchIds.has(getPatchIds()[index] || ""),
            item: stackState.items[index] || null,
          })),
          settings: traceSettings,
          options: { patchInputBasis },
          ready: applyReady,
          staging:
            uiState.patchInput.loading ||
            uiState.romInputs.some((input) => input.loading) ||
            stackState.items.some((item) => !!item.progress),
          busy: anyJobBusy,
          error:
            [uiState.inputNotice, uiState.patchNotice, uiState.outputNotice].find(
              (notice) => notice.visible && notice.level !== "warning",
            )?.message ||
            weaveExport.error ||
            null,
          progress: outputState.applyButton.progress || weaveExport.progress,
          output: {
            downloadable: !!outputState.pendingDownloadFileName,
            name: outputState.resolvedOutputName,
            requestedName: outputState.displayFileName,
            compression: outputState.compressionFormat,
            ready: isApplyButtonActionable(outputState.applyButton),
          },
          cheats: {
            enabled: cheatsOn,
            names: cheatNames,
            conflict: cheatConflictMessage || null,
            outputReady: !!completedCheats,
          },
          weave: {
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
          },
        };
      },
      actions: {
        createPatch: {
          description: "Create and download a combined patch from the enabled patches and cheats.",
          enabled: createActionEnabled,
          execute: () => {
            if (createActionEnabled) return combinedPatch.run();
            return undefined;
          },
        },
        apply: {
          description: "Apply the staged patch stack and download the output.",
          enabled: applyActionEnabled,
          execute: () => {
            if (applyActionEnabled) return resolvedOutputController.runPrimaryAction();
            return undefined;
          },
        },
        download: {
          description: "Download the completed patched output.",
          enabled: downloadActionEnabled,
          execute: () => {
            if (downloadActionEnabled) return resolvedOutputController.runPrimaryAction();
            return undefined;
          },
        },
        cancel: {
          description: "Cancel the active output operation.",
          enabled: cancelActionEnabled,
          execute: () => {
            if (combinedPatch.busy) return combinedPatch.cancel();
            if (weaveExport.busy) return weaveExport.cancelExport();
            if (outputState.applyButton.loading) return resolvedOutputController.cancelPrimaryAction?.();
            return undefined;
          },
        },
        exportWeave: {
          description: "Create or download a weave from the staged ROM and patches.",
          enabled: weaveExport.ready && !anyJobBusy,
          execute: () => {
            if (weaveExport.ready && !anyJobBusy) return weaveExport.runExport();
            return undefined;
          },
        },
      },
    },
    props.active !== false,
  );

  return (
    <>
      <ApplyWorkflowFormView
        cheatsPage={props.cheatsPage}
        mode={mode}
        combinedPatch={combinedPatch}
        createModeControls={props.createModeControls}
        createCheatSampleRequestId={props.createCheatSampleRequestId}
        onPracticeDrop={(files) => handleUnifiedDrop(files)}
        cheats={({ headerStripConflict, renderStack }) => (
          <CheatDatabaseSection
            classifyDatabaseCheats={classifyDatabaseCheats}
            classifyManualCode={classifyManualCode}
            {...practiceCheatCatalog}
            onSaveAsPatch={saveCheatsAsPatch}
            onSelectionChange={handleCheatSelection}
            onPresenceChange={setCheatsPresent}
            outputSummary={completedCheats}
            rom={cheatRom}
            renderStack={renderStack}
            validationMessage={cheatConflictMessage || headerStripConflict}
          />
        )}
        cheatsOn={cheatsOn}
        cheatsPresent={cheatsPresent}
        onPracticeCheatSampleChange={setPracticeCheatSample}
        emulatorOutput={completedOutput}
        msu1={{
          files: msu1Files ?? [],
          onFiles: (files) => setPack({ files, rom: currentRom, session: activeWeaveSession }),
        }}
        weaveExport={weaveExport}
        weaveMetaById={weaveMetaById}
        weaveSessionMatches={weaveSessionMatches}
        controllers={{
          notice: localNoticeController,
          output: resolvedOutputController,
          patchStack: resolvedStackController,
          ui: resolvedUiController,
        }}
        {...(weaveRomEnforced && activeWeaveSession?.chainEndpointChecks.input
          ? { weaveExpectedRomChecks: activeWeaveSession.chainEndpointChecks.input }
          : {})}
        {...(weaveRomEnforced && activeWeaveSession?.romExpectation
          ? { weaveRomExpectation: activeWeaveSession.romExpectation }
          : {})}
        weaveTools={{
          memberChecksSkipped: memberChecksSkipped && !!activeWeaveSession,
          hasOptionalEntries:
            !!activeWeaveSession?.entries.some((entry) => entry.optional) || disabledPatchIds.size > 0,
          outputVerification,
          setWeavePackage: changeWeavePackage,
        }}
        onWeaveMetaChange={updateWeaveMetaImmediately}
        onDraftValidityChange={onDraftValidityChange}
        applyValidationError={applyValidationError}
        onWeaveMetaBulkChange={updateWeaveMetaForIdsImmediately}
        onAlwaysPatchAnyway={props.onAlwaysPatchAnyway}
        onSelectTab={props.onSelectTab}
        onSelectView={props.onSelectView}
        onTestOriginal={(index: number) => {
          const source = lastInputsRef.current[index];
          if (source) void testOriginal(source);
        }}
        onTrace={emitApplyFormInputTrace}
        onUnifiedDrop={handleUnifiedDropFiles}
        patchEnablement={{
          disabledIds: disabledPatchIds,
          getPatchIds,
          onToggle: togglePatchEnabled,
        }}
        patchInputBasis={patchInputBasis}
        onPatchInputBasisChange={handlePatchInputBasisChange}
        dropError={dropError}
        pendingDrops={pendingDrops}
        romLookupRequest={props.romLookupRequest}
        startup={startup}
      />
      {candidateSelectionDialog}
      {createRomChoice ? (
        <Modal
          onClose={() => setCreateRomChoice(null)}
          open
          subtitle={localizer.message("ui.combinedPatch.romChoice.subtitle", { name: createRomChoice[0]?.name || "" })}
          title={localizer.message("ui.combinedPatch.romChoice.title")}
          variant="select-modal"
        >
          <SelectionTree
            items={[
              {
                id: "original",
                name: localizer.message("ui.combinedPatch.romChoice.replace"),
                note: localizer.message("ui.combinedPatch.romChoice.replaceNote"),
                selectable: true,
              },
              {
                id: "modified",
                name: localizer.message("ui.combinedPatch.romChoice.modified"),
                note: localizer.message("ui.combinedPatch.romChoice.modifiedNote"),
                selectable: true,
              },
            ]}
            onSelect={(id) => {
              const files = createRomChoice;
              setCreateRomChoice(null);
              if (id === "original") handleUnifiedDrop(files);
              else props.onCreateRomDrop?.(files, true);
            }}
          />
        </Modal>
      ) : null}
    </>
  );
}

export { ApplyPatchForm };
