import { type MutableRefObject, useMemo, useRef } from "react";
import {
  createRomInputRow,
  getChecksumProgressInfoPatch,
  getPendingInputDisplayFileName,
  getProgressDetails,
  getProgressStagedInputInfo,
  isCompressedInputFileName,
  sortRomInputs,
} from "./apply-session-inputs.ts";
import { getEngineError } from "../../lib/errors.ts";
import { getTraceSourceSummaries, logUiError } from "./apply-session-logging.ts";
import type { StageGenerationMachine } from "./apply-session-staging-state-machine.ts";
import type { useLocalPatcherSessionState } from "./apply-session-state.ts";
import type {
  ApplyWorkflowStageSnapshot,
  LocalApplyPatchFormSessionOptions,
  StagedInputInfo,
} from "./apply-session-types.ts";
import { getBinarySourceFileName, toInputProgress } from "./input-session-helpers.ts";
import type { BinarySource } from "./patcher-form.ts";
import { isWorkflowDisposedError, toError } from "./patcher-form-session-utils.ts";
import type { RomInputRowState } from "./patcher-ui-state.ts";
import { useLatestRef } from "./use-latest-ref.ts";
import { createWaitingWorkflowProgress } from "./workflow-run-hooks.ts";
import type { ProgressEvent } from "../../types/workflow-runtime-types.ts";

// A patch-only archive that was optimistically staged in the ROM bucket throws this (carrying the
// `reclassifiedToPatch` detail) once its descent surfaces patch leaves but no ROM payload, so the ROM
// staging tears down and the is_rom=false progress it emitted re-homes it into the patch bucket.
const isArchiveReclassifiedToPatchError = (error: unknown): boolean =>
  !!error &&
  typeof error === "object" &&
  (error as { details?: { reclassifiedToPatch?: unknown } }).details?.reclassifiedToPatch === true;

type SessionState = ReturnType<typeof useLocalPatcherSessionState>;
type RomInputPatch = Omit<Partial<RomInputRowState>, "info"> & { info?: Partial<RomInputRowState["info"]> };

/** The first file of a pass shows its own progress; the ones queued behind it show that they wait. */
const createQueuedProgress = (
  isQueued: boolean,
  initialProgress: ReturnType<typeof createWaitingWorkflowProgress>,
): ReturnType<typeof createWaitingWorkflowProgress> => (isQueued ? createWaitingWorkflowProgress() : initialProgress);

const resolveChdCodecMode = (info: StagedInputInfo, existing: RomInputRowState | undefined, finalized: boolean) => {
  if (info.chdCodecMode !== undefined) return info.chdCodecMode;
  return finalized ? null : existing?.chdCodecMode;
};

const mergeRowInfo = ({
  existing,
  finalized,
  index,
  info,
}: {
  existing: RomInputRowState | undefined;
  finalized: boolean;
  index: number;
  info: StagedInputInfo;
}) => ({
  archiveName: info.archiveName || existing?.info.archiveName || "",
  checksumTiming: info.checksumTiming || existing?.info.checksumTiming || "",
  checksumVariants: info.checksumVariants ?? existing?.info.checksumVariants,
  crc32: info.checksums?.crc32 || existing?.info.crc32 || "",
  fileName: info.fileName || existing?.info.fileName || `Input ${index + 1}`,
  identification: info.identification ?? existing?.info.identification,
  identificationStatus: info.identificationStatus ?? existing?.info.identificationStatus,
  md5: info.checksums?.md5 || existing?.info.md5 || "",
  romProbe: info.romProbe ?? existing?.info.romProbe,
  romInfo: info.romInfo ?? existing?.info.romInfo ?? "",
  romType: info.romType ?? existing?.info.romType,
  sha1: info.checksums?.sha1 || existing?.info.sha1 || "",
  validationPhase: finalized ? "idle" : existing?.info.validationPhase || "idle",
});

const mergeSheetFields = (info: StagedInputInfo, existing: RomInputRowState | undefined) => ({
  cueFileName: info.cueFileName ?? existing?.cueFileName,
  cueText: info.cueText ?? existing?.cueText,
  gdiFileName: info.gdiFileName ?? existing?.gdiFileName,
  gdiText: info.gdiText ?? existing?.gdiText,
});

const buildFinalRomInputRow = ({
  current,
  finalized,
  getInputKey,
  index,
  inputs,
  initialProgress,
  rawInfo,
  resolveRowInfo,
}: {
  current: RomInputRowState[];
  finalized: boolean;
  getInputKey: (source: BinarySource, sources?: BinarySource[]) => string;
  index: number;
  inputs: BinarySource[];
  initialProgress: ReturnType<typeof createWaitingWorkflowProgress>;
  rawInfo: StagedInputInfo;
  resolveRowInfo: (info: StagedInputInfo) => StagedInputInfo;
}) => {
  const info = resolveRowInfo(rawInfo);
  const id = info.id || getInputKey(inputs[index] as BinarySource, inputs);
  const byId = new Map(current.map((entry) => [entry.id, entry]));
  const existing = byId.get(id) || current.find((entry) => entry.order === (info.order ?? index));
  return createRomInputRow({
    ...existing,
    archivePathEntries: info.parentCompressions ?? existing?.archivePathEntries,
    chdCodecMode: resolveChdCodecMode(info, existing, finalized),
    chdMode: info.chdMode ?? existing?.chdMode,
    ...mergeSheetFields(info, existing),
    groupId: info.groupId ?? existing?.groupId,
    id,
    info: mergeRowInfo({ existing, finalized, index, info }),
    kind: info.kind ?? existing?.kind,
    loading: !finalized,
    order: info.order ?? index,
    patchable: info.patchable ?? existing?.patchable,
    progress: finalized ? null : existing?.progress || createQueuedProgress(index > 0, initialProgress),
    size: info.size ?? existing?.size,
    sourceSize: info.sourceSize ?? existing?.sourceSize,
  });
};

const getPendingValidationPhase = (existing: RomInputRowState | undefined, input: BinarySource) => {
  const phase = existing?.info.validationPhase;
  if (phase === "extract" || phase === "checksum") return phase;
  return isCompressedInputFileName(getBinarySourceFileName(input, "")) ? "extract" : phase;
};

const buildPendingRomInputRow = ({
  current,
  getInputKey,
  index,
  initialProgress,
  input,
  inputs,
  retained,
  hasRetainedInputs,
}: {
  current: RomInputRowState[];
  getInputKey: (source: BinarySource, sources?: BinarySource[]) => string;
  index: number;
  initialProgress: ReturnType<typeof createWaitingWorkflowProgress>;
  input: BinarySource;
  inputs: BinarySource[];
  retained: boolean;
  hasRetainedInputs: boolean;
}) => {
  const id = getInputKey(input, inputs);
  const existing = current.find((entry) => entry.id === id) || current.find((entry) => entry.order === index);
  const retainedRow = retained ? existing : undefined;
  return createRomInputRow({
    ...existing,
    id,
    info: {
      ...existing?.info,
      archiveName: existing?.info.archiveName || "",
      fileName: existing?.info.fileName || getPendingInputDisplayFileName(input, `Input ${index + 1}`),
      validationPhase: getPendingValidationPhase(existing, input),
    },
    loading: retainedRow ? retainedRow.loading : true,
    order: index,
    progress:
      existing?.progress ||
      (retainedRow ? null : createQueuedProgress(index > 0 || hasRetainedInputs, initialProgress)),
  });
};

const handleInputProgress = (
  event: ProgressEvent,
  {
    emitSessionTrace,
    generation,
    getInputKey,
    inputProgressGenerationRef,
    inputStageGenerationRef,
    mergeRomInput,
    progressGeneration,
    reclassifyArchiveToPatch,
    reclassifiedInputKeys,
    retainedInputKeys,
    resolveRowInfo,
    snapshotInputs,
  }: {
    emitSessionTrace: (message: string, details?: Record<string, unknown>) => void;
    generation: number;
    getInputKey: (source: BinarySource, sources?: BinarySource[]) => string;
    inputProgressGenerationRef: MutableRefObject<number>;
    inputStageGenerationRef: MutableRefObject<number>;
    mergeRomInput: (info: StagedInputInfo, patch?: RomInputPatch) => void;
    progressGeneration: number;
    reclassifyArchiveToPatch: (source: BinarySource) => void;
    reclassifiedInputKeys: Set<string>;
    retainedInputKeys: Set<string>;
    resolveRowInfo: (info: StagedInputInfo) => StagedInputInfo;
    snapshotInputs: BinarySource[];
  },
) => {
  const details = getProgressDetails(event);
  if (inputStageGenerationRef.current !== generation || inputProgressGenerationRef.current !== progressGeneration) {
    emitSessionTrace("stageInput progress ignored", {
      currentGeneration: inputStageGenerationRef.current,
      currentProgressGeneration: inputProgressGenerationRef.current,
      generation,
      progress: {
        fileName: details.fileName,
        order: details.order,
        percent: event.percent,
        sourceId: details.sourceId,
        stage: details.stage,
      },
      progressGeneration,
      reason: "stale-generation",
    });
    return;
  }
  const sourceId = typeof details.sourceId === "string" ? details.sourceId : "";
  if (!sourceId) {
    emitSessionTrace("stageInput progress ignored", {
      generation,
      progress: { fileName: details.fileName, order: details.order, percent: event.percent, stage: details.stage },
      progressGeneration,
      reason: "missing-sourceId",
    });
    return;
  }
  const info = resolveRowInfo(getProgressStagedInputInfo(event));
  const source = typeof info.order === "number" ? snapshotInputs[info.order] : undefined;
  if (source && info.isRom === false) {
    const inputKey = getInputKey(source, snapshotInputs);
    if (!reclassifiedInputKeys.has(inputKey)) {
      reclassifiedInputKeys.add(inputKey);
      emitSessionTrace("stageInput reclassify archive to patch bucket", {
        fileName: info.fileName,
        generation,
        order: info.order,
        sourceId,
      });
      reclassifyArchiveToPatch(source);
    }
    return;
  }
  if (source && retainedInputKeys.has(getInputKey(source, snapshotInputs))) {
    emitSessionTrace("stageInput progress ignored", {
      generation,
      order: info.order,
      progressGeneration,
      reason: "retained-input",
      sourceId,
    });
    return;
  }
  emitSessionTrace("stageInput progress", {
    fileName: info.fileName,
    generation,
    order: info.order,
    percent: event.percent,
    progressGeneration,
    sourceId,
    stage: details.stage,
  });
  const extractLabel =
    info.fileName && /extract/i.test(String(event.label || "")) ? `Extracting ${info.fileName}` : undefined;
  mergeRomInput(info, {
    ...getChecksumProgressInfoPatch(details),
    progress: toInputProgress(extractLabel ? { ...event, label: extractLabel } : event),
  });
};

/** The patch a staging event is about; one that names none is about the first. */
const getProgressPatchIndex = (event: ProgressEvent) => {
  const { order } = getProgressDetails(event);
  return typeof order === "number" && order >= 0 ? order : 0;
};

const hasPatchListChanged = (currentKeys: readonly string[], stagedKeys: readonly string[]) =>
  currentKeys.length !== stagedKeys.length || currentKeys.some((key, index) => key !== stagedKeys[index]);

/**
 * Sidecars are only discovered by the first pass, so after a mid-staging reorder or removal
 * the user's list MUST win and newly discovered sidecars MUST be appended after it.
 */
const appendSidecarPatches = ({
  currentPatches,
  discoveredInfos,
  discoveredPatches,
  stagedPatches,
}: {
  currentPatches: BinarySource[];
  discoveredInfos: Array<StagedInputInfo | null | undefined>;
  discoveredPatches: BinarySource[];
  stagedPatches: BinarySource[];
}) => {
  const sidecars = discoveredPatches.filter((patch) => !stagedPatches.includes(patch));
  return {
    infos: [
      ...currentPatches.map(() => undefined),
      ...sidecars.map((sidecar) => discoveredInfos[discoveredPatches.indexOf(sidecar)]),
    ],
    patches: [...currentPatches, ...sidecars],
    sidecarCount: sidecars.length,
  };
};

/** Info for every listed patch: what this pass found, else what its card already had, else its file name. */
const buildPatchInfoByKey = ({
  getPatchKey,
  infos,
  patches,
  retainedInfos,
}: {
  getPatchKey: (source: BinarySource, sources?: BinarySource[]) => string;
  infos: Array<StagedInputInfo | null | undefined>;
  patches: BinarySource[];
  retainedInfos: Record<string, StagedInputInfo>;
}) =>
  Object.fromEntries(
    patches.map((patch, index) => {
      const key = getPatchKey(patch, patches);
      return [
        key,
        infos[index] || retainedInfos[key] || { fileName: getBinarySourceFileName(patch, `Patch ${index + 1}`) },
      ];
    }),
  );

const withoutKey = <T>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
};

interface InputStagingContext {
  machines: {
    inputStageMachine: StageGenerationMachine;
    patchStageMachine: StageGenerationMachine;
  };
  report: {
    emitSessionTrace: (message: string, details?: Record<string, unknown>) => void;
    onError?: (error: Error) => void;
    setSectionErrorMessage: (placement: "input" | "output" | "patch", error: Error) => void;
  };
  rows: {
    getInputKey: (source: BinarySource, sources?: BinarySource[]) => string;
    getPatchKey: (source: BinarySource, sources?: BinarySource[]) => string;
    getStableInputInfo: (info: StagedInputInfo, sources: BinarySource[]) => StagedInputInfo;
    mergeRomInput: (info: StagedInputInfo, patch?: RomInputPatch) => void;
    /** Move a staged archive out of the ROM bucket into the patch bucket - invoked when Rust's
     * probe-manifest identifies it as a patch-only container (`is_rom === false`). */
    reclassifyArchiveToPatch: (source: BinarySource) => void;
    updatePatches: (nextPatches: BinarySource[]) => void;
  };
  session: Pick<
    SessionState,
    | "setInputStaging"
    | "setPatchInfoByKey"
    | "setPatchProgress"
    | "setPatchProgressByKey"
    | "setPatchStaging"
    | "setRomInputs"
  > & {
    setPatchValidationPending?: (pending: boolean) => void;
  };
  stage: {
    getCurrentSnapshot?: () => ApplyWorkflowStageSnapshot;
    stageInput?: LocalApplyPatchFormSessionOptions["stageInput"];
    stagePatches?: LocalApplyPatchFormSessionOptions["stagePatches"];
    validatePatches?: LocalApplyPatchFormSessionOptions["validatePatches"];
  };
}

// Owns the imperative input/patch staging routines that populate ROM rows and patch info from the
// staging workflow, including the stage-generation guarding that drops results from superseded runs.
// Returns stable functions driven by the parent's input/patch/settings effects.
const useInputStaging = (context: InputStagingContext) => {
  const contextRef = useLatestRef(context);
  const validationRunRef = useRef(0);
  /** The stage generation of the running pass that ends the patches' loading state, if there is one. */
  const loadingPatchPassRef = useRef<number | null>(null);
  return useMemo(() => {
    const failVerifyingPatches = (snapshot: ApplyWorkflowStageSnapshot, error: Error) => {
      const { getPatchKey } = contextRef.current.rows;
      contextRef.current.session.setPatchInfoByKey((current) => {
        const next = { ...current };
        for (const patch of snapshot.patches) {
          const key = getPatchKey(patch, snapshot.patches);
          const info = next[key];
          if (info?.validationState === "verifying") {
            next[key] = {
              ...info,
              validationErrorCode: getEngineError(error)?.code,
              validationMessage: error.message,
              validationState: "invalid",
            };
          }
        }
        return next;
      });
    };

    // Defer the dry-run until the cards can show their parsed patch information.
    // Each affected row shows "Verifying…" until its verdict arrives.
    const validatePatchesDeferred = (snapshot: ApplyWorkflowStageSnapshot, generationArg?: number) => {
      const { machines, report, rows, session, stage } = contextRef.current;
      const patchStageGenerationRef = machines.patchStageMachine.stageGenerationRef;
      const generation = generationArg ?? patchStageGenerationRef.current;
      const { getPatchKey } = rows;
      const { setPatchInfoByKey } = session;
      const { setPatchValidationPending } = session;
      const { validatePatches } = stage;
      const validationRun = ++validationRunRef.current;
      if (!(validatePatches && snapshot.patches.length)) {
        setPatchValidationPending?.(false);
        return;
      }
      setPatchValidationPending?.(true);
      report.emitSessionTrace("patch validation pending", {
        generation,
        patchCount: snapshot.patches.length,
      });
      const mergeInfos = (infos: Array<StagedInputInfo | null | undefined>) => {
        if (patchStageGenerationRef.current !== generation || validationRunRef.current !== validationRun) return;
        setPatchInfoByKey((current) => {
          const next = { ...current };
          snapshot.patches.forEach((patch, index) => {
            const info = infos[index];
            if (info) next[getPatchKey(patch, snapshot.patches)] = info;
          });
          return next;
        });
      };
      // Dry-run validation MUST NOT emit staging progress, which would hide the
      // parsed card behind placeholders again; merge verification updates instead.
      void validatePatches(snapshot, mergeInfos)
        .then(mergeInfos)
        .catch((error) => {
          if (patchStageGenerationRef.current !== generation || validationRunRef.current !== validationRun) return;
          const normalized = toError(error);
          if (isWorkflowDisposedError(normalized)) return;
          failVerifyingPatches(snapshot, normalized);
          logUiError("Patch validation failed", normalized);
        })
        .finally(() => {
          if (validationRunRef.current !== validationRun) return;
          setPatchValidationPending?.(false);
          report.emitSessionTrace("patch validation settled", {
            generation,
            patchCount: snapshot.patches.length,
          });
        });
    };

    const syncPatchFiles = (
      snapshot: ApplyWorkflowStageSnapshot,
      options: {
        silent?: boolean;
        /** Index of the first newly-added patch; earlier patches keep their staged cards. */
        freshFromIndex?: number;
        /** Exact set of re-staged slots (a single in-place replace); every other card keeps its
         * resolved state, so only these indices shimmer. Takes precedence over `freshFromIndex`. */
        freshIndices?: ReadonlySet<number>;
      } = {},
    ) => {
      const { machines, report, rows, session, stage } = contextRef.current;
      const { patchStageMachine } = machines;
      const patchStageGenerationRef = patchStageMachine.stageGenerationRef;
      const { getPatchKey, updatePatches } = rows;
      const { setPatchInfoByKey, setPatchProgress, setPatchProgressByKey, setPatchStaging } = session;
      const { setSectionErrorMessage, onError } = report;
      const { stagePatches } = stage;
      const generation = patchStageMachine.nextStageGeneration();
      validationRunRef.current += 1;
      session.setPatchValidationPending?.(false);
      const stagedPatchKeys = snapshot.patches.map((patch) => getPatchKey(patch, snapshot.patches));
      const getCurrentPatchList = () => {
        const currentSnapshot = contextRef.current.stage.getCurrentSnapshot?.() ?? snapshot;
        const getCurrentKey = contextRef.current.rows.getPatchKey;
        const currentKeys = currentSnapshot.patches.map((patch) => getCurrentKey(patch, currentSnapshot.patches));
        return { changed: hasPatchListChanged(currentKeys, stagedPatchKeys), currentKeys, currentSnapshot };
      };
      const restartForChangedPatchList = (reason: string): boolean => {
        const { changed, currentSnapshot } = getCurrentPatchList();
        if (!changed) return false;
        report.emitSessionTrace("patch staging restarted for changed patch list", {
          currentPatchCount: currentSnapshot.patches.length,
          generation,
          reason,
          stagedPatchCount: snapshot.patches.length,
        });
        syncPatchFiles(currentSnapshot);
        return true;
      };
      const getCurrentPatchKey = (order: number): string | null => {
        const stagedKey = stagedPatchKeys[order];
        if (!stagedKey) return null;
        return getCurrentPatchList().currentKeys.includes(stagedKey) ? stagedKey : null;
      };
      let expandedPatchSources = false;
      if (!(snapshot.patches.length && stagePatches)) {
        setPatchStaging(false);
        setPatchProgress(null);
        setPatchProgressByKey({});
        return;
      }
      const silent = options.silent === true;
      // Patches before this index are already staged in OPFS; only the appended tail
      // shows progress so their resolved cards stay put instead of flashing "Waiting".
      const freshFromIndex = Math.max(0, Math.min(options.freshFromIndex ?? 0, snapshot.patches.length));
      // A single in-place replace re-stages only its slot; every other card keeps its resolved state.
      const { freshIndices } = options;
      const isFreshIndex = (index: number) => (freshIndices ? freshIndices.has(index) : index >= freshFromIndex);
      const firstFreshIndex = freshIndices
        ? snapshot.patches.findIndex((_patch, index) => freshIndices.has(index))
        : freshFromIndex;
      const preserveExistingProgress = freshIndices ? true : freshFromIndex > 0;
      const initialProgress = {
        indeterminate: true,
        label: "Preparing patch...",
        message: "Preparing patch...",
      };
      if (!silent) {
        loadingPatchPassRef.current = generation;
        setPatchStaging(true);
        setPatchProgress(null);
        setPatchProgressByKey((current) => {
          const next = preserveExistingProgress ? { ...current } : {};
          snapshot.patches.forEach((patch, index) => {
            if (!isFreshIndex(index)) return;
            next[getPatchKey(patch, snapshot.patches)] =
              index === firstFreshIndex ? initialProgress : createWaitingWorkflowProgress();
          });
          return next;
        });
      }
      void stagePatches(snapshot, {
        // A nested patch archive can fan out into several leaf patches; grow the React patch stack
        // to N independent sources so every selected patch shows as its own row (mirrors inputs).
        onImplicitPatches: (patches, infos = []) => {
          if (patchStageGenerationRef.current !== generation) return;
          if (restartForChangedPatchList("archive expanded")) return;
          expandedPatchSources = true;
          updatePatches(patches);
          setPatchInfoByKey(
            Object.fromEntries(
              patches.map((patch, index) => [
                getPatchKey(patch, patches),
                infos[index] || { fileName: getBinarySourceFileName(patch, `Patch ${index + 1}`) },
              ]),
            ),
          );
        },
        // The patch finished its eager parse while the ROM is still staging. Surface its parsed info
        // (format/name/requirements) and drop its staging progress so the card leaves "Reading…" the
        // moment the patch is read - the ROM keeps staging, and the deferred dry-run flips the card to
        // "Verifying…" once the ROM lands.
        onPatchStaged: (info, order) => {
          if (patchStageGenerationRef.current !== generation || !info) return;
          const key = getCurrentPatchKey(order);
          if (!key) return;
          setPatchInfoByKey((current) => ({ ...current, [key]: info }));
          if (silent) return;
          setPatchProgressByKey((current) => withoutKey(current, key));
        },
        onProgress: (event) => {
          if (silent || patchStageGenerationRef.current !== generation) return;
          if (!snapshot.patches.length) {
            setPatchProgress(toInputProgress(event));
            return;
          }
          const key = getCurrentPatchKey(getProgressPatchIndex(event));
          if (!key) return;
          setPatchProgressByKey((current) => ({
            ...current,
            [key]: toInputProgress(event),
          }));
        },
      })
        .then((infos) => {
          if (patchStageGenerationRef.current !== generation) return;
          if (expandedPatchSources) return;
          const currentSnapshot = contextRef.current.stage.getCurrentSnapshot?.() ?? snapshot;
          const getCurrentKey = contextRef.current.rows.getPatchKey;
          setPatchInfoByKey(
            Object.fromEntries(
              currentSnapshot.patches.flatMap((patch, index) => {
                const key = getCurrentKey(patch, currentSnapshot.patches);
                const stagedIndex = stagedPatchKeys.indexOf(key);
                if (stagedIndex < 0) return [];
                return [
                  [key, infos[stagedIndex] || { fileName: getBinarySourceFileName(patch, `Patch ${index + 1}`) }],
                ];
              }),
            ),
          );
          // The card now shows info + cheap preflight; run the deferred deep validation silently in
          // the background so it no longer makes the patch look like it is hanging.
          contextRef.current.report.emitSessionTrace("patch staging complete; deferred validation dispatched", {
            generation,
            patchCount: currentSnapshot.patches.length,
          });
          validatePatchesDeferred(currentSnapshot, generation);
        })
        .catch((error) => {
          if (patchStageGenerationRef.current !== generation) return;
          if (restartForChangedPatchList("stage failed")) return;
          const normalizedError = toError(error);
          if (isWorkflowDisposedError(normalizedError)) return;
          failVerifyingPatches(snapshot, normalizedError);
          logUiError("Patch staging failed", normalizedError);
          setSectionErrorMessage("patch", normalizedError);
          onError?.(normalizedError);
        })
        .finally(() => {
          if (patchStageGenerationRef.current !== generation) return;
          if (!silent) {
            loadingPatchPassRef.current = null;
            setPatchStaging(false);
            setPatchProgress(null);
            setPatchProgressByKey({});
          }
        });
    };

    const syncRomInput = (snapshot: ApplyWorkflowStageSnapshot, previousInputs: BinarySource[] = []) => {
      const { machines, report, rows, session, stage } = contextRef.current;
      const { inputStageMachine, patchStageMachine } = machines;
      const inputStageGenerationRef = inputStageMachine.stageGenerationRef;
      const inputProgressGenerationRef = inputStageMachine.progressGenerationRef;
      const patchStageGeneration = patchStageMachine.stageGenerationRef.current;
      const { emitSessionTrace, onError, setSectionErrorMessage } = report;
      const { getInputKey, getPatchKey, getStableInputInfo, mergeRomInput, reclassifyArchiveToPatch, updatePatches } =
        rows;
      const { setInputStaging, setPatchInfoByKey, setRomInputs } = session;
      const { stageInput } = stage;
      const { generation, progressGeneration } = inputStageMachine.nextRunGeneration();
      const stagedPatchKeys = snapshot.patches.map((patch) => getPatchKey(patch, snapshot.patches));
      // An archive Rust identifies as patch-only (`is_rom === false`) is moved to the patch bucket once;
      // the move supersedes this run, so a per-run guard is enough to fire a single reclassify.
      const reclassifiedInputKeys = new Set<string>();
      const retainedInputKeys = new Set(previousInputs.map((input) => getInputKey(input, previousInputs)));
      emitSessionTrace("input staging sync started", {
        generation,
        hasStageInput: !!stageInput,
        inputCount: snapshot.inputs.length,
        patchCount: snapshot.patches.length,
        previousCount: previousInputs.length,
        progressGeneration,
        retainedCount: retainedInputKeys.size,
        sources: getTraceSourceSummaries(snapshot.inputs, "Input"),
      });
      if (!(snapshot.inputs[0] && stageInput)) {
        emitSessionTrace("input staging sync skipped", {
          generation,
          hasFirstInput: !!snapshot.inputs[0],
          hasStageInput: !!stageInput,
        });
        setInputStaging(false);
        setRomInputs([]);
        return;
      }
      setInputStaging(true);
      const initialProgress = {
        indeterminate: true,
        label: "Preparing input...",
        message: "Preparing input...",
      };
      const resolveRowInfo = (info: StagedInputInfo) => getStableInputInfo(info, snapshot.inputs);
      const replaceRomInputs = (infos: StagedInputInfo[], finalized: boolean) => {
        setRomInputs((current) => {
          return sortRomInputs(
            infos.map((rawInfo, index) =>
              buildFinalRomInputRow({
                current,
                finalized,
                getInputKey,
                index,
                initialProgress,
                inputs: snapshot.inputs,
                rawInfo,
                resolveRowInfo,
              }),
            ),
          );
        });
      };
      const deliverImplicitPatches = (
        discoveredPatches: BinarySource[],
        discoveredInfos: Array<StagedInputInfo | null | undefined> = [],
      ) => {
        if (!discoveredPatches.length) return;
        const currentSnapshot = contextRef.current.stage.getCurrentSnapshot?.() ?? snapshot;
        const getCurrentKey = contextRef.current.rows.getPatchKey;
        const currentKeys = currentSnapshot.patches.map((patch) => getCurrentKey(patch, currentSnapshot.patches));
        const isListChanged = hasPatchListChanged(currentKeys, stagedPatchKeys);
        let patches = discoveredPatches;
        let infos: Array<StagedInputInfo | null | undefined> = discoveredInfos;
        if (isListChanged) {
          const appended = appendSidecarPatches({
            currentPatches: currentSnapshot.patches,
            discoveredInfos,
            discoveredPatches,
            stagedPatches: snapshot.patches,
          });
          if (!appended.sidecarCount) return;
          ({ infos, patches } = appended);
          emitSessionTrace("stageInput implicit patches appended to changed patch list", {
            generation,
            sidecarCount: appended.sidecarCount,
          });
        }
        emitSessionTrace("stageInput implicit patches", {
          generation,
          patchCount: patches.length,
          patches: patches.map((patch, index) => getBinarySourceFileName(patch, `Patch ${index + 1}`)),
        });
        updatePatches(patches);
        setPatchInfoByKey((current) =>
          buildPatchInfoByKey({ getPatchKey, infos, patches, retainedInfos: isListChanged ? current : {} }),
        );
      };
      setRomInputs((current) =>
        sortRomInputs(
          snapshot.inputs.map((input, index) =>
            buildPendingRomInputRow({
              current,
              getInputKey,
              hasRetainedInputs: retainedInputKeys.size > 0,
              index,
              initialProgress,
              input,
              inputs: snapshot.inputs,
              retained: retainedInputKeys.has(getInputKey(input, snapshot.inputs)),
            }),
          ),
        ),
      );
      emitSessionTrace("stageInput dispatched", {
        generation,
        inputCount: snapshot.inputs.length,
        progressGeneration,
      });
      void stageInput(snapshot, {
        onChecksum: (info) => {
          if (inputStageGenerationRef.current !== generation) {
            emitSessionTrace("stageInput checksum ignored", {
              currentGeneration: inputStageGenerationRef.current,
              generation,
              reason: "stale-generation",
            });
            return;
          }
          emitSessionTrace("stageInput checksum", {
            fileName: info.fileName,
            hasChecksums: !!info.checksums,
            order: info.order,
            size: info.size,
            sourceSize: info.sourceSize,
          });
          mergeRomInput(resolveRowInfo(info), {
            info: { validationPhase: "idle" },
            loading: false,
            progress: null,
          });
        },
        onImplicitPatches: (discoveredPatches, discoveredInfos) => {
          if (inputStageGenerationRef.current !== generation) {
            emitSessionTrace("stageInput implicit patches ignored", {
              currentGeneration: inputStageGenerationRef.current,
              generation,
              reason: "stale-generation",
            });
            return;
          }
          deliverImplicitPatches(discoveredPatches, discoveredInfos);
        },
        onPrepared: (infos) => {
          if (inputStageGenerationRef.current !== generation) return;
          emitSessionTrace("stageInput prepared", { generation, infoCount: infos.length });
          replaceRomInputs(infos, false);
        },
        onProgress: (event) =>
          handleInputProgress(event, {
            emitSessionTrace,
            generation,
            getInputKey,
            inputProgressGenerationRef,
            inputStageGenerationRef,
            mergeRomInput,
            progressGeneration,
            reclassifyArchiveToPatch,
            reclassifiedInputKeys,
            retainedInputKeys,
            resolveRowInfo,
            snapshotInputs: snapshot.inputs,
          }),
        onState: (info) => {
          if (inputStageGenerationRef.current !== generation) {
            emitSessionTrace("stageInput state ignored", {
              currentGeneration: inputStageGenerationRef.current,
              generation,
              reason: "stale-generation",
            });
            return;
          }
          emitSessionTrace("stageInput state", {
            fileName: info.fileName,
            generation,
            order: info.order,
            size: info.size,
            sourceSize: info.sourceSize,
          });
          mergeRomInput(resolveRowInfo(info), {
            info: { validationPhase: "idle" },
            loading: false,
            progress: null,
          });
        },
      })
        .then((infos) => {
          if (inputStageGenerationRef.current !== generation) {
            emitSessionTrace("stageInput complete ignored", {
              currentGeneration: inputStageGenerationRef.current,
              generation,
              infoCount: infos.length,
              reason: "stale-generation",
            });
            return;
          }
          emitSessionTrace("stageInput complete", {
            generation,
            infoCount: infos.length,
            infos: infos.map((info) => ({
              fileName: info.fileName,
              order: info.order,
              size: info.size,
              sourceSize: info.sourceSize,
              wasDecompressed: info.wasDecompressed,
            })),
          });
          replaceRomInputs(infos, true);
          // The ROM is now staged and the controller has resolved each patch's target, so run the
          // deferred deep validation. This is the race-free trigger for a patch dropped BEFORE its
          // ROM: the card flips to "Verifying…" the moment the ROM lands, then shows the verdict.
          // A same-tick patch staging run owns validation for the shared snapshot. Without this guard,
          // ROM and patch completion each queued the same silent validation (and re-extracted archives).
          const currentSnapshot = contextRef.current.stage.getCurrentSnapshot?.() ?? snapshot;
          if (currentSnapshot.patches.length && patchStageMachine.stageGenerationRef.current === patchStageGeneration) {
            validatePatchesDeferred(currentSnapshot);
          }
        })
        .catch((error) => {
          const normalizedError = toError(error);
          if (isWorkflowDisposedError(normalizedError)) return;
          // A patch-only archive optimistically staged in the ROM bucket aborts its ROM staging so the
          // reclassify (driven by the is_rom=false progress it already emitted) can re-home it to the
          // patch bucket. That teardown is expected, not a failure - do not surface it.
          if (isArchiveReclassifiedToPatchError(normalizedError)) {
            emitSessionTrace("stageInput reclassified to patch bucket", { generation });
            return;
          }
          if (inputStageGenerationRef.current !== generation) {
            emitSessionTrace("stageInput failure ignored", {
              currentGeneration: inputStageGenerationRef.current,
              generation,
              message: normalizedError.message,
              reason: "stale-generation",
            });
            return;
          }
          emitSessionTrace("stageInput failed", {
            generation,
            message: normalizedError.message,
            name: normalizedError.name,
          });
          logUiError("Input staging failed", normalizedError);
          setSectionErrorMessage("input", normalizedError);
          onError?.(normalizedError);
        })
        .finally(() => {
          if (inputStageGenerationRef.current !== generation) {
            emitSessionTrace("stageInput finalizer ignored", {
              currentGeneration: inputStageGenerationRef.current,
              generation,
              reason: "stale-generation",
            });
            return;
          }
          emitSessionTrace("stageInput finalizer", {
            generation,
          });
          setInputStaging(false);
          setRomInputs((current) =>
            current.map((entry) =>
              createRomInputRow({
                ...entry,
                info: { ...entry.info, validationPhase: "idle" },
                loading: false,
                progress: null,
              }),
            ),
          );
        });
    };

    /** Ends the loading state of a patch that was removed before a pass started for it. */
    const settleIdlePatchStaging = () => {
      const { machines, session } = contextRef.current;
      if (loadingPatchPassRef.current === machines.patchStageMachine.currentStageGeneration()) return;
      session.setPatchStaging(false);
    };

    return { settleIdlePatchStaging, syncPatchFiles, syncRomInput, validatePatchesDeferred };
  }, [contextRef]);
};

export { useInputStaging };
