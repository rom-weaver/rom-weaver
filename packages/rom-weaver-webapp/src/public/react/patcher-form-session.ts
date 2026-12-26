import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CREATE_ARCHIVE_COMPRESSION_FORMATS,
  CREATE_ROM_SPECIFIC_COMPRESSION_FORMATS,
} from "../../lib/compression/container-format-registry.ts";
import { emitTraceLog } from "../../lib/logging.ts";
import { sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import { formatCodedErrorForDisplay } from "../../presentation/errors.ts";
import { identifiedOutputBaseName } from "../../presentation/identify-title.ts";
import { createBrowserLocalizer } from "../../presentation/localization/index.ts";
import type { CompressionFormat } from "../../types/settings.ts";
import type { ApplyWorkflowResult } from "../../types/workflow-runtime-types.ts";
import { inertOutputController, inertStackController, useLiveStoreController } from "./apply-session-controllers.ts";
import {
  createRomInputRow,
  getPendingInputDisplayFileName,
  resolveMergedRomFileName,
  sortRomInputs,
} from "./apply-session-inputs.ts";
import { getTraceSourceSummaries, logUiError } from "./apply-session-logging.ts";
import { createStageSettingsKey, getLegacyCompressionThreads } from "./apply-session-settings.ts";
import {
  hasSameRecordValues,
  useStableSourceKeys,
  useStageGenerationMachine,
} from "./apply-session-staging-state-machine.ts";
import { useLocalPatcherSessionState } from "./apply-session-state.ts";
import type {
  ApplyExecutionTimingTracker,
  ApplyWorkflowStageSnapshot,
  LocalApplyPatchFormSessionOptions,
  StagedInputInfo,
} from "./apply-session-types.ts";
import { getBinarySourceListStableIds, getBinarySourceSize, sameBinarySourceLists } from "./input-session-helpers.ts";
import { getGeneratedOutputName } from "./output-view-model.ts";
import { buildCheatOutputBaseName } from "../../lib/output/output-name-composition.ts";
import type { ApplyPatchFormSettings, BinarySource, NoticeController } from "./patcher-form.ts";
import {
  formatElapsedTiming,
  getRequestedOutputName,
  isWorkflowDisposedError,
  resolvePendingDownloadFileName,
  toError,
} from "./patcher-form-session-utils.ts";
import { createOutputSizeSummary } from "./patcher-presentation.ts";
import type { InputProgress, NoticeState, RomInputRowState } from "./patcher-ui-state.ts";
import {
  buildNoticeViewState,
  buildOutputViewState,
  buildStackViewState,
  buildUiViewState,
} from "./patcher-view-models.ts";
import { useApplyDownloadOrchestration } from "./use-apply-download-orchestration.ts";
import { useCompressionResolver } from "./use-compression-resolver.ts";
import { useInputStaging } from "./use-input-staging.ts";
import { useInputUiController, usePatchStackController } from "./use-patcher-controllers.ts";
import { useActiveAbortController, useDisposableCleanup } from "./workflow-run-hooks.ts";
import { retainBrowserSource, releaseBrowserSource } from "../../storage/browser/browser-source-primitives.ts";
import { isPatchFileChecksumFailure } from "./patch-validation-failure.ts";
import { clearApplyEntries } from "./emulator-session-store.ts";

// weavePackage is read from the settings by the form directly and persisted as the user toggles
// Include ROM; counting it as a changed default would reset every per-job override (such as the
// chosen weave format) back to the defaults.
const withoutWeavePackage = ({ weavePackage: _weave, bundlePackage: _bundle, ...rest }: Record<string, unknown> = {}) =>
  rest;
// The app's flat settings hold requireInputChecksumMatch at the top level and under validation.
// The wrong-ROM card saves it mid-job, so the session copies it over on its own.
const withoutRequireMatch = ({ requireInputChecksumMatch: _match, ...rest }: Record<string, unknown> = {}) => rest;
const createSettingsIdentityKey = (settings: ApplyPatchFormSettings) => {
  const output = withoutWeavePackage(settings.output);
  const identity = {
    ...withoutRequireMatch(withoutWeavePackage(settings)),
    output: Object.keys(output).length ? output : undefined,
    validation: withoutRequireMatch(settings.validation),
  };
  return JSON.stringify(identity, (_key, value) => (typeof value === "function" ? "[function]" : value));
};

const sameStringSet = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean =>
  left.size === right.size && [...left].every((value) => right.has(value));

const DEFAULT_COMPRESSION_OPTIONS = [
  "none",
  ...CREATE_ARCHIVE_COMPRESSION_FORMATS,
  ...CREATE_ROM_SPECIFIC_COMPRESSION_FORMATS,
];

// Coalesce ROM- and patch-bucket staging that lands close together into ONE staging tick
// so their archive extractions overlap (prepareWorkflow already fans out setInput + addPatch
// within a single pass) instead of the ROM bucket finishing before the patch bucket's pass
// begins. Kept short - a lone upload (or a single multi-file drop, which already arrives in
// one render) still stages almost immediately; this only buys the brief moment needed to fold
// a ROM and its patches dropped a beat apart into the same concurrent batch.
const STAGE_COALESCE_WINDOW_MS = 80;

const useLocalApplyPatchFormSession = ({
  inputs,
  patches,
  settings,
  defaultInputs = [],
  defaultPatches = [],
  defaultSettings = {},
  disabled = false,
  threads,
  containerInputsEnabled = true,
  compressionOptions = DEFAULT_COMPRESSION_OPTIONS,
  onInputsChange,
  onPatchesChange,
  onSettingsChange,
  onSelectView,
  onProgress,
  onApplyComplete,
  onError,
  applyPatches,
  applyReady = false,
  applyDisabled = false,
  applyValidationError,
  downloadOutput,
  defaultPatchBasis = "auto",
  resolvedOutputCompression,
  resolvedOutputName,
  resolvedOutputNameKey,
  cheatNames = [],
  disabledPatchIds,
  getPatchSlotIds,
  stageInput,
  stagePatches,
  validatePatches,
  setPatchTarget,
  setPatchOption,
}: LocalApplyPatchFormSessionOptions) => {
  const [internalInputs, setInternalInputs] = useState(defaultInputs);
  const [internalPatches, setInternalPatches] = useState(defaultPatches);
  const [internalSettings, setInternalSettings] = useState<ApplyPatchFormSettings>(defaultSettings);
  const defaultSettingsKey = useMemo(() => createSettingsIdentityKey(defaultSettings), [defaultSettings]);
  const appliedDefaultSettingsKeyRef = useRef(defaultSettingsKey);
  const [checksumOverride, setChecksumOverride] = useState<"off" | "on" | "used">("off");
  const checksumOverrideChecked = checksumOverride === "on";
  const setChecksumOverrideChecked = useCallback((checked: boolean) => setChecksumOverride(checked ? "on" : "off"), []);
  const markChecksumOverrideUsed = useCallback(() => setChecksumOverride("used"), []);
  const session = useLocalPatcherSessionState();
  const {
    localState,
    setCompletedApplyTimeMs,
    setCompletedCompressionTimeMs,
    setCompletedSizeSummary,
    setCompletedWarnings,
    setErrorMessage,
    setInputStaging,
    setOutputErrorMessage,
    setOutputName,
    setOutputNameEdited,
    setPatchInfoByKey,
    setPatchProgress,
    setPatchProgressByKey,
    setPatchStaging,
    setPendingDownloadFileName,
    setPendingDownloadSaved,
    setProgress,
    setRomInputs,
  } = session;
  const [outputCompressionEdited, setOutputCompressionEdited] = useState(false);
  const [failurePlacement, setFailurePlacement] = useState<"input" | "output" | "patch" | null>(null);
  const {
    busy,
    completedApplyTimeMs,
    completedCompressionTimeMs,
    completedSizeSummary,
    failureMessage,
    inputStaging,
    outputErrorMessage,
    outputName,
    outputNameEdited,
    patchInfoByKey,
    patchProgress,
    patchProgressByKey,
    patchStaging,
    pendingDownloadFileName,
    pendingDownloadSaved,
    progress,
    romInputs,
  } = localState;
  const [applyQueued, setApplyQueued] = useState(false);
  const [patchValidationPending, setPatchValidationPending] = useState(false);
  const [patchChangePending, setPatchChangePending] = useState(false);
  const ownsApplyOutputRef = useRef(false);
  const { disposeActiveCleanup: disposeActiveOutputCleanup, rememberActiveCleanup: rawRememberActiveOutputCleanup } =
    useDisposableCleanup();
  const rememberActiveOutputCleanup = useCallback(
    (cleanup: (() => void | Promise<void>) | null | undefined) => {
      ownsApplyOutputRef.current = Boolean(cleanup);
      rawRememberActiveOutputCleanup(cleanup);
    },
    [rawRememberActiveOutputCleanup],
  );
  const { abortActiveOperation, activeAbortControllerRef, rememberAbortController } = useActiveAbortController();
  const pendingDownloadFileNameRef = useRef<string | null>(null);
  const pendingDownloadResultRef = useRef<ApplyWorkflowResult | null>(null);
  // Whether the pending result was produced under a manual name, noted when it is first seen.
  const pendingResultManualNameRef = useRef<{ manual: boolean; result: ApplyWorkflowResult } | null>(null);
  const patchChangePendingRef = useRef(false);
  const previousPatchEnablementRef = useRef<ReadonlySet<string> | null>(null);
  const applyExecutionTimingRef = useRef<ApplyExecutionTimingTracker>({
    applyStartedAt: null,
    compressionStartedAt: null,
  });
  const inputStageMachine = useStageGenerationMachine();
  // `keys` snapshots the stable source keys AT sync time. A cleared/removed then re-added source keeps
  // its name/size/lastModified signature but is minted a FRESH key (useStableSourceKeys forgets a
  // removed source), so comparing keys - not raw signatures - lets the coalescing effect below see a
  // re-add as a genuine change and re-stage (re-prompting selection) even when the debounce swallowed
  // the intermediate empty state.
  const inputStageSyncRef = useRef<{ inputs: BinarySource[]; keys: string[]; settingsKey: string }>({
    inputs: [],
    keys: [],
    settingsKey: "",
  });
  const patchStageMachine = useStageGenerationMachine();
  const patchStageSyncRef = useRef<{
    inputs: BinarySource[];
    keys: string[];
    patches: BinarySource[];
    settingsKey: string;
  }>({
    inputs: [],
    keys: [],
    patches: [],
    settingsKey: "",
  });
  const effectiveInputs = inputs === undefined ? internalInputs : inputs;
  const activePatches = patches === undefined ? internalPatches : patches;
  const outputPatches = useMemo(() => {
    if (!disabledPatchIds?.size) return activePatches;
    const ids = getPatchSlotIds?.() ?? getBinarySourceListStableIds(activePatches);
    return activePatches.filter((_, index) => !disabledPatchIds.has(ids[index] || ""));
  }, [activePatches, disabledPatchIds, getPatchSlotIds]);
  const retainedSources = useMemo(
    () => new Set<BinarySource>([...effectiveInputs, ...activePatches]),
    [activePatches, effectiveInputs],
  );
  useEffect(() => {
    for (const source of retainedSources) retainBrowserSource(source);
    return () => {
      for (const source of retainedSources) void releaseBrowserSource(source).catch(() => undefined);
    };
  }, [retainedSources]);
  const activeSettings = settings === undefined ? internalSettings : settings;
  const emitSessionTrace = useCallback(
    (message: string, details?: Record<string, unknown>) =>
      emitTraceLog(
        {
          logLevel: activeSettings.logging?.level,
          namespace: "ui:apply-session",
          onLog: activeSettings.logging?.sink,
        },
        message,
        details,
      ),
    [activeSettings],
  );
  const {
    activeCompression,
    displayedCompression,
    effectiveActiveCompression,
    formatPending,
    outputOptions,
    requestedCompression,
    selectedOutputOptionLabel,
    z3dsLabelSource,
  } = useCompressionResolver({
    activeSettings,
    compressionOptions,
    effectiveInputs,
    outputCompressionEdited,
    resolvedOutputCompression,
    romInputs,
  });
  const formatSessionError = useCallback(
    (error: Error) =>
      formatCodedErrorForDisplay(error, createBrowserLocalizer((activeSettings as { language?: string }).language)),
    [activeSettings],
  );
  const setSectionErrorMessage = useCallback(
    (placement: "input" | "output" | "patch", error: Error) => {
      setFailurePlacement(placement);
      setErrorMessage(formatSessionError(error));
    },
    [formatSessionError, setErrorMessage],
  );
  const clearDismissibleErrors = useCallback(() => {
    setFailurePlacement(null);
    setErrorMessage("");
    setOutputErrorMessage("");
  }, [setErrorMessage, setOutputErrorMessage]);
  const outputSourceKey = useMemo(
    () =>
      JSON.stringify({
        inputs: getBinarySourceListStableIds(effectiveInputs),
        patches: getBinarySourceListStableIds(outputPatches),
      }),
    [effectiveInputs, outputPatches],
  );
  const hasPendingDownload = !!pendingDownloadFileName;
  const setPendingDownloadReadyFileName = useCallback(
    (fileName: string) => {
      const normalizedFileName = sanitizeTypedOutputName(fileName) || "output";
      pendingDownloadFileNameRef.current = normalizedFileName;
      setPendingDownloadFileName(normalizedFileName);
    },
    [setPendingDownloadFileName],
  );

  useEffect(() => {
    if (settings !== undefined) return;
    if (appliedDefaultSettingsKeyRef.current === defaultSettingsKey) return;
    appliedDefaultSettingsKeyRef.current = defaultSettingsKey;
    setInternalSettings(defaultSettings);
  }, [defaultSettings, defaultSettingsKey, settings]);

  const defaultRequireInputChecksumMatch = defaultSettings.validation?.requireInputChecksumMatch;
  useEffect(() => {
    setInternalSettings((current) =>
      current.validation?.requireInputChecksumMatch === defaultRequireInputChecksumMatch
        ? current
        : {
            ...current,
            validation: { ...current.validation, requireInputChecksumMatch: defaultRequireInputChecksumMatch },
          },
    );
  }, [defaultRequireInputChecksumMatch]);

  const clearPendingDownload = useCallback(() => {
    pendingDownloadFileNameRef.current = null;
    pendingDownloadResultRef.current = null;
    setPendingDownloadFileName(null);
    setPendingDownloadSaved(false);
  }, [setPendingDownloadFileName, setPendingDownloadSaved]);
  const resetCompletedOutputState = useCallback(() => {
    setCompletedApplyTimeMs(null);
    setCompletedCompressionTimeMs(null);
    setCompletedSizeSummary(createOutputSizeSummary());
    setCompletedWarnings([]);
    setProgress(null);
    clearPendingDownload();
  }, [
    clearPendingDownload,
    setCompletedApplyTimeMs,
    setCompletedCompressionTimeMs,
    setCompletedSizeSummary,
    setCompletedWarnings,
    setProgress,
  ]);
  const { getKey: getInputKey } = useStableSourceKeys(effectiveInputs, "input");
  const { getKey: getPatchKey } = useStableSourceKeys(activePatches, "patch");
  // A run stages one ROM input (a disc's tracks share it), so its identified
  // title names the output.
  const identifiedTitle = identifiedOutputBaseName(romInputs[0]?.info.identification);
  const identifiedOutputBase = activeSettings.output?.identifiedName === false ? null : identifiedTitle;
  const generatedOutputName = getGeneratedOutputName(
    effectiveInputs[0],
    outputPatches,
    activeSettings.output || {},
    identifiedOutputBase,
  );
  const requestedOutputName = outputNameEdited ? getRequestedOutputName(outputName) : undefined;
  // Noted when a result is first seen, before the name can be cleared. A manually named
  // run's resolved/result name must not leak back in as the automatic name afterwards.
  const pendingDownloadResult = pendingDownloadResultRef.current;
  if (pendingDownloadResult && pendingResultManualNameRef.current?.result !== pendingDownloadResult) {
    pendingResultManualNameRef.current = {
      manual: !!sanitizeTypedOutputName(requestedOutputName),
      result: pendingDownloadResult,
    };
  }
  const isPendingResultManuallyNamed = !!pendingDownloadResult && !!pendingResultManualNameRef.current?.manual;
  const currentResolvedOutputName =
    outputPatches.length && resolvedOutputName && (!resolvedOutputNameKey || resolvedOutputNameKey === outputSourceKey)
      ? resolvedOutputName
      : "";
  const automaticResolvedOutputName = effectiveInputs.length
    ? currentResolvedOutputName || generatedOutputName
    : generatedOutputName;
  const resolvedThreads = activeSettings.workers?.threads ?? getLegacyCompressionThreads(activeSettings) ?? threads;
  const automaticDisplayOutputName = buildCheatOutputBaseName(automaticResolvedOutputName, cheatNames);
  const effectiveResolvedOutputName = requestedOutputName || automaticDisplayOutputName;
  const stageSettingsKey = useMemo(
    () =>
      createStageSettingsKey({
        containerInputsEnabled,
        settings: activeSettings,
        threads: resolvedThreads,
      }),
    [activeSettings, containerInputsEnabled, resolvedThreads],
  );
  const createStageSnapshot = useCallback(
    (): ApplyWorkflowStageSnapshot => ({
      defaultPatchBasis,
      inputs: effectiveInputs,
      options: {
        ...activeSettings,
        input: {
          ...activeSettings.input,
          containerInputsEnabled,
        },
        output: {
          ...activeSettings.output,
          compression: requestedCompression,
          outputName: requestedOutputName,
        },
        threads: resolvedThreads,
      },
      patches: activePatches,
    }),
    [
      activePatches,
      activeSettings,
      containerInputsEnabled,
      defaultPatchBasis,
      effectiveInputs,
      requestedOutputName,
      requestedCompression,
      resolvedThreads,
    ],
  );
  const stagedPatchInfos = outputPatches
    .map((patch) => patchInfoByKey[getPatchKey(patch)])
    .filter((info): info is StagedInputInfo => !!info);
  // Per-patch run options, index-aligned with activePatches: a filtered run
  // rebuilds its workflow stages, so the run replays these onto the fresh ones.
  const activePatchOptions = activePatches.map((patch) => {
    const info = patchInfoByKey[getPatchKey(patch)];
    return {
      ...(info?.basisChoice ? { basis: info.basisChoice } : {}),
      ...(info?.headerChoice === "keep" || info?.headerChoice === "strip" ? { header: info.headerChoice } : {}),
      ...(info?.n64ByteOrderChoice ? { n64ByteOrder: info.n64ByteOrderChoice } : {}),
      ...(info?.validateInputChecksum ? { validateInputChecksum: info.validateInputChecksum } : {}),
      ...(info?.validateOutputChecksum ? { validateOutputChecksum: info.validateOutputChecksum } : {}),
    };
  });
  const applyTimingText = formatElapsedTiming(completedApplyTimeMs);
  const compressTimingText = formatElapsedTiming(completedCompressionTimeMs);
  // Download-button total: every action that produced the output (apply +
  // recompress), not just the apply pass.
  const totalTimingText =
    completedApplyTimeMs === null && completedCompressionTimeMs === null
      ? ""
      : formatElapsedTiming((completedApplyTimeMs ?? 0) + (completedCompressionTimeMs ?? 0));
  const strictInputChecksumValidation = activeSettings.validation?.requireInputChecksumMatch === true;
  const hasStrictInputChecksumMismatch =
    strictInputChecksumValidation && stagedPatchInfos.some((info) => info.checksumPreflightMismatch === true);
  // Only when every mismatching patch failed its own file CRC does the override row drop the wrong-ROM wording.
  const checksumOverrideNamesDamagedPatch =
    hasStrictInputChecksumMismatch &&
    stagedPatchInfos
      .filter((info) => info.checksumPreflightMismatch === true)
      .every((info) => isPatchFileChecksumFailure(info.validationErrorCode));
  const inputNoticeMessage = failurePlacement === "input" ? failureMessage : "";
  const patchNoticeMessage = failurePlacement === "patch" ? failureMessage : "";
  const outputRuntimeNoticeMessage = outputErrorMessage || (failurePlacement === "output" ? failureMessage : "");
  const effectiveOutputNoticeMessage = outputRuntimeNoticeMessage;
  const outputWarningMessage = localState.completedWarnings.join(" ");
  // Deferred patch validation has no staging progress, but its verdict still controls whether the
  // next run is safe. Keep a queued Apply behind that silent pass.
  const applyPreparationPending =
    inputStaging ||
    patchStaging ||
    patchValidationPending ||
    !!patchProgress ||
    Object.keys(patchProgressByKey).length > 0 ||
    romInputs.some((entry) => entry.loading || !!entry.progress);
  const strictInputChecksumBlocked =
    hasStrictInputChecksumMismatch && !checksumOverrideChecked && !applyPreparationPending;
  const patchValidationBlocked = stagedPatchInfos.some(
    (info) => info.validationState === "invalid" && info.checksumPreflightMismatch !== true,
  );
  // A DCP fault has no "Apply anyway" override, so the blocked reason must not offer one.
  const dcpPatchBlocked = stagedPatchInfos.some((info) => info.dcp && info.validationState === "invalid");
  const applyQueueBlocked =
    !!applyValidationError ||
    !!failureMessage ||
    !!outputErrorMessage ||
    strictInputChecksumBlocked ||
    patchValidationBlocked;
  const canQueueApply = !!effectiveInputs.length;
  const canStartApply = canQueueApply && applyReady && !applyQueueBlocked && !applyPreparationPending;
  const disposeActiveOutput = useCallback(() => {
    clearPendingDownload();
    disposeActiveOutputCleanup();
    if (ownsApplyOutputRef.current) {
      ownsApplyOutputRef.current = false;
      clearApplyEntries();
    }
  }, [clearPendingDownload, disposeActiveOutputCleanup]);

  const clearActiveApplyProgress = useCallback(() => {
    setProgress(null);
    setPatchProgress(null);
    setPatchProgressByKey({});
    setRomInputs((current) =>
      current.map((entry) =>
        entry.progress || entry.loading
          ? createRomInputRow({
              ...entry,
              loading: false,
              progress: null,
            })
          : entry,
      ),
    );
  }, [setPatchProgress, setPatchProgressByKey, setProgress, setRomInputs]);

  const invalidateCompletedOutputState = useCallback(() => {
    disposeActiveOutput();
    resetCompletedOutputState();
  }, [disposeActiveOutput, resetCompletedOutputState]);

  const cancelActiveOperation = abortActiveOperation;

  // Retire a finished output, or stop the run that is making one. Without the cancel, a run for a
  // replaced ROM finishes later and its output downloads as if it belonged to the current ROM.
  const retireOutput = useCallback(() => {
    cancelActiveOperation();
    invalidateCompletedOutputState();
  }, [cancelActiveOperation, invalidateCompletedOutputState]);

  useEffect(
    () => () => {
      cancelActiveOperation();
      disposeActiveOutput();
    },
    [cancelActiveOperation, disposeActiveOutput],
  );

  useEffect(() => {
    const configuredOutputName = activeSettings.output?.outputName || "";
    setOutputName(configuredOutputName);
    setOutputNameEdited(!!configuredOutputName.trim());
    if (pendingDownloadResultRef.current && hasPendingDownload) {
      setPendingDownloadReadyFileName(
        resolvePendingDownloadFileName({
          automaticOutputName: automaticDisplayOutputName,
          preferAutomaticName: isPendingResultManuallyNamed,
          requestedOutputName: configuredOutputName,
          resultOutputName: pendingDownloadResultRef.current.output.fileName,
        }),
      );
    }
  }, [
    activeSettings.output?.outputName,
    automaticDisplayOutputName,
    hasPendingDownload,
    isPendingResultManuallyNamed,
    setPendingDownloadReadyFileName,
    setOutputName,
    setOutputNameEdited,
  ]);

  useEffect(() => {
    setPatchInfoByKey((current) => {
      const nextInfoByKey: Record<string, StagedInputInfo> = {};
      for (const patch of activePatches) {
        const key = getPatchKey(patch, activePatches);
        if (current[key]) nextInfoByKey[key] = current[key];
      }
      return hasSameRecordValues(current, nextInfoByKey) ? current : nextInfoByKey;
    });
    setPatchProgressByKey((current) => {
      const nextProgressByKey: Record<string, InputProgress> = {};
      for (const patch of activePatches) {
        const key = getPatchKey(patch, activePatches);
        if (current[key]) nextProgressByKey[key] = current[key];
      }
      return hasSameRecordValues(current, nextProgressByKey) ? current : nextProgressByKey;
    });
  }, [activePatches, getPatchKey, setPatchInfoByKey, setPatchProgressByKey]);

  useEffect(() => {
    if (hasStrictInputChecksumMismatch) return;
    setChecksumOverride("off");
  }, [hasStrictInputChecksumMismatch]);

  const localUiState = useMemo(
    () =>
      buildUiViewState({
        busy,
        checksumOverrideChecked,
        checksumOverrideNamesDamagedPatch,
        checksumOverrideUsed: checksumOverride === "used" && (busy || hasPendingDownload),
        disabled,
        effectiveOutputNoticeMessage,
        hasStrictInputChecksumMismatch,
        inputNoticeMessage,
        inputStaging,
        outputRuntimeNoticeMessage,
        outputWarningMessage,
        patchNoticeMessage,
        patchProgress,
        patchProgressByKey,
        patchStaging,
        romInputs,
      }),
    [
      busy,
      checksumOverride,
      checksumOverrideChecked,
      checksumOverrideNamesDamagedPatch,
      disabled,
      inputStaging,
      hasPendingDownload,
      hasStrictInputChecksumMismatch,
      effectiveOutputNoticeMessage,
      inputNoticeMessage,
      outputRuntimeNoticeMessage,
      outputWarningMessage,
      patchProgress,
      patchProgressByKey,
      patchStaging,
      patchNoticeMessage,
      romInputs,
    ],
  );
  const localStackState = useMemo(
    () =>
      buildStackViewState({
        activePatches,
        busy,
        disabled,
        getPatchKey,
        patchInfoByKey,
        patchProgressByKey,
        patchStaging,
        romInputs,
      }),
    [activePatches, busy, disabled, getPatchKey, patchInfoByKey, patchProgressByKey, patchStaging, romInputs],
  );
  const localOutputState = useMemo(
    () =>
      buildOutputViewState({
        activeSettings,
        applyBlocked: !!applyValidationError || strictInputChecksumBlocked || patchValidationBlocked,
        applyBlockedByDamagedPatch:
          checksumOverrideNamesDamagedPatch && !applyValidationError && !patchValidationBlocked,
        applyBlockedByDcpPatch: dcpPatchBlocked && !applyValidationError,
        applyQueued,
        applyTimingText,
        busy,
        canQueueApply,
        completedSizeSummary,
        compressTimingText,
        disabled: disabled || applyDisabled,
        displayedCompression,
        effectiveResolvedOutputName,
        formatPending,
        hasPendingDownload,
        identifiedTitle,
        outputName,
        outputNameEdited,
        outputOptions,
        pendingDownloadFileName,
        pendingDownloadSaved,
        progress,
        selectedOutputOptionLabel,
        totalTimingText,
        z3dsLabelSource,
      }),
    [
      applyQueued,
      applyDisabled,
      applyValidationError,
      activeSettings,
      checksumOverrideNamesDamagedPatch,
      dcpPatchBlocked,
      strictInputChecksumBlocked,
      patchValidationBlocked,
      identifiedTitle,
      applyTimingText,
      busy,
      canQueueApply,
      completedSizeSummary,
      compressTimingText,
      disabled,
      displayedCompression,
      effectiveResolvedOutputName,
      formatPending,
      hasPendingDownload,
      pendingDownloadFileName,
      pendingDownloadSaved,
      outputOptions,
      outputName,
      outputNameEdited,
      progress,
      selectedOutputOptionLabel,
      totalTimingText,
      z3dsLabelSource,
    ],
  );
  const localNoticeState = useMemo<NoticeState>(
    () => buildNoticeViewState({ failureMessage, failurePlacement }),
    [failureMessage, failurePlacement],
  );

  const updateSettings = useCallback(
    (nextSettings: ApplyPatchFormSettings, keepChecksumOverride = false) => {
      if (!keepChecksumOverride) setChecksumOverride("off");
      setApplyQueued(false);
      clearDismissibleErrors();
      invalidateCompletedOutputState();
      if (settings === undefined) setInternalSettings(nextSettings);
      onSettingsChange?.(nextSettings);
    },
    [clearDismissibleErrors, invalidateCompletedOutputState, onSettingsChange, settings],
  );
  const commitSettings = useCallback(
    (nextSettings: ApplyPatchFormSettings) => {
      // The finished output stays, so a spent override still describes it.
      setChecksumOverride((current) => (current === "used" ? current : "off"));
      setApplyQueued(false);
      clearDismissibleErrors();
      if (settings === undefined) setInternalSettings(nextSettings);
      onSettingsChange?.(nextSettings);
    },
    [clearDismissibleErrors, onSettingsChange, settings],
  );
  useEffect(() => {
    if (!outputCompressionEdited || activeCompression === effectiveActiveCompression) return;
    updateSettings(
      {
        ...activeSettings,
        output: {
          ...activeSettings.output,
          compression: effectiveActiveCompression,
        },
      },
      true,
    );
  }, [activeCompression, activeSettings, effectiveActiveCompression, outputCompressionEdited, updateSettings]);
  const updatePatches = useCallback(
    (nextPatches: BinarySource[]) => {
      setChecksumOverride("off");
      patchChangePendingRef.current = true;
      setPatchChangePending(true);
      const previousPatchIds = new Set(getBinarySourceListStableIds(activePatches));
      const hasNewPatch = getBinarySourceListStableIds(nextPatches).some((id) => !previousPatchIds.has(id));
      if (stagePatches && hasNewPatch) setPatchStaging(true);
      emitSessionTrace("patch list updated; retiring output", {
        hasNewPatch,
        nextPatchCount: nextPatches.length,
        previousPatchCount: activePatches.length,
        sources: getTraceSourceSummaries(nextPatches, "Patch"),
      });
      clearDismissibleErrors();
      invalidateCompletedOutputState();
      setPatchInfoByKey((current) => {
        const nextInfoByKey: Record<string, StagedInputInfo> = {};
        for (const patch of nextPatches) {
          const key = getPatchKey(patch, nextPatches);
          if (current[key]) nextInfoByKey[key] = current[key];
        }
        return nextInfoByKey;
      });
      if (patches === undefined) setInternalPatches(nextPatches);
      onPatchesChange?.(nextPatches);
    },
    [
      activePatches,
      clearDismissibleErrors,
      emitSessionTrace,
      getPatchKey,
      invalidateCompletedOutputState,
      onPatchesChange,
      patches,
      setPatchInfoByKey,
      setPatchStaging,
      stagePatches,
    ],
  );
  const getStableInputInfo = useCallback(
    (info: StagedInputInfo, sources: BinarySource[]) => {
      const source = typeof info.order === "number" ? sources[info.order] : undefined;
      const stableId = source ? getInputKey(source, sources) : info.id;
      return stableId && stableId !== info.id ? { ...info, id: stableId } : info;
    },
    [getInputKey],
  );
  const mergeRomInput = useCallback(
    (
      info: StagedInputInfo,
      patch: Omit<Partial<RomInputRowState>, "info"> & { info?: Partial<RomInputRowState["info"]> } = {},
    ) => {
      const rowId = info.id || patch.id;
      if (!rowId) return;
      setRomInputs((current) => {
        const existing =
          current.find((entry) => entry.id === rowId) ||
          (typeof info.order === "number" ? current.find((entry) => entry.order === info.order) : undefined) ||
          createRomInputRow({
            id: rowId,
            info: {
              archiveName: info.archiveName || "",
              fileName: info.fileName || "",
            },
            order: info.order ?? current.length,
          });
        const archiveName = info.archiveName || patch.info?.archiveName || existing.info.archiveName;
        const fileName = resolveMergedRomFileName({
          archiveName,
          existingFileName: existing.info.fileName,
          nextFileName: info.fileName ?? patch.info?.fileName,
        });
        const nextRow = createRomInputRow({
          ...existing,
          ...patch,
          // Detail-less ticks (`probe-identity`, `probe-variant-plan`) parse to an empty array, not
          // undefined, so `??` would blank a resolved archive path for a frame. Only a non-empty
          // parse replaces it - matching how `archiveName` falls through on "".
          archivePathEntries: info.parentCompressions?.length
            ? info.parentCompressions
            : ((patch as Partial<RomInputRowState>).archivePathEntries ?? existing.archivePathEntries),
          chdCodecMode:
            info.chdCodecMode === undefined ? (patch.chdCodecMode ?? existing.chdCodecMode) : info.chdCodecMode,
          chdMode: info.chdMode ?? patch.chdMode ?? existing.chdMode,
          cueText: info.cueText ?? patch.cueText ?? existing.cueText,
          decompressionTimeMs: info.decompressionTimeMs ?? patch.decompressionTimeMs ?? existing.decompressionTimeMs,
          gdiText: info.gdiText ?? patch.gdiText ?? existing.gdiText,
          groupId: info.groupId ?? patch.groupId ?? existing.groupId,
          id: rowId,
          info: {
            ...existing.info,
            ...patch.info,
            archiveName,
            checksumTiming: info.checksumTiming ?? patch.info?.checksumTiming ?? existing.info.checksumTiming,
            checksumVariants: info.checksumVariants ?? patch.info?.checksumVariants ?? existing.info.checksumVariants,
            checksumVariantPlan:
              info.checksumVariantPlan ?? patch.info?.checksumVariantPlan ?? existing.info.checksumVariantPlan,
            crc32: info.checksums?.crc32 ?? patch.info?.crc32 ?? existing.info.crc32,
            fileName,
            identification: info.identification ?? patch.info?.identification ?? existing.info.identification,
            identificationStatus:
              info.identificationStatus ?? patch.info?.identificationStatus ?? existing.info.identificationStatus,
            md5: info.checksums?.md5 ?? patch.info?.md5 ?? existing.info.md5,
            romProbe: info.romProbe ?? patch.info?.romProbe ?? existing.info.romProbe,
            romInfo: info.romInfo ?? patch.info?.romInfo ?? existing.info.romInfo,
            romType: info.romType ?? existing.info.romType,
            sha1: info.checksums?.sha1 ?? patch.info?.sha1 ?? existing.info.sha1,
            validationPhase: patch.info?.validationPhase ?? existing.info.validationPhase,
          },
          kind: info.kind ?? patch.kind ?? existing.kind,
          order: info.order ?? patch.order ?? existing.order,
          patchable: info.patchable ?? patch.patchable ?? existing.patchable,
          size: info.size ?? patch.size ?? existing.size,
          sourceSize: info.sourceSize ?? patch.sourceSize ?? existing.sourceSize,
        });
        const remaining = current.filter((entry) => entry.id !== rowId && entry.id !== existing.id);
        return sortRomInputs([...remaining, nextRow]);
      });
    },
    [setRomInputs],
  );
  const updateInputs = useCallback(
    (nextInputs: BinarySource[]) => {
      setChecksumOverride("off");
      retireOutput();
      // The same ROM added again is not staged again, so its patch checks and the staging pass that may
      // still be loading it MUST stay current: nothing else would finish the row or let Apply start.
      const sameInputs = sameBinarySourceLists(nextInputs, effectiveInputs);
      if (!sameInputs) {
        inputStageMachine.nextRunGeneration();
        setPatchInfoByKey((current) =>
          Object.fromEntries(
            Object.entries(current).map(([key, info]) => [
              key,
              {
                ...info,
                checksumPreflightMismatch: false,
                sourceChecksumState: "unknown",
                validationActualValue: "",
                validationLabel: "",
                validationMessage: "",
                validationState: "",
                validationValues: [],
              },
            ]),
          ),
        );
      }
      const generation = inputStageMachine.currentStageGeneration();
      emitSessionTrace("input list updated", {
        generation,
        nextCount: nextInputs.length,
        previousCount: effectiveInputs.length,
        progressGeneration: inputStageMachine.currentProgressGeneration(),
        sources: getTraceSourceSummaries(nextInputs, "Input"),
      });
      if (inputs === undefined) setInternalInputs(nextInputs);
      onInputsChange?.(nextInputs);
      clearDismissibleErrors();
      setProgress(null);
      if (!sameInputs) setInputStaging(false);
      setRomInputs((current) => {
        if (!nextInputs.length) return [];
        const byId = new Map(current.map((entry) => [entry.id, entry]));
        return sortRomInputs(
          nextInputs.map((input, index) => {
            const id = getInputKey(input, nextInputs);
            const existing = byId.get(id);
            return createRomInputRow({
              ...existing,
              id,
              info: {
                ...existing?.info,
                archiveName: existing?.info.archiveName || "",
                fileName: existing?.info.fileName || getPendingInputDisplayFileName(input, `Input ${index + 1}`),
                validationPhase: "idle",
              },
              loading: existing?.loading ?? false,
              order: index,
              progress: existing?.progress || null,
              size: existing?.size ?? getBinarySourceSize(input) ?? undefined,
              sourceSize: existing?.sourceSize ?? getBinarySourceSize(input) ?? undefined,
            });
          }),
        );
      });
      return generation;
    },
    [
      clearDismissibleErrors,
      emitSessionTrace,
      effectiveInputs,
      getInputKey,
      inputStageMachine,
      inputs,
      onInputsChange,
      retireOutput,
      setInputStaging,
      setPatchInfoByKey,
      setProgress,
      setRomInputs,
    ],
  );
  // Move a dropped archive that Rust identified as a patch-only container out of the ROM bucket and into
  // the patch bucket. The unified drop stages every archive to the ROM bucket optimistically (no
  // pre-extract probe); the staging run reports `is_rom === false` from Rust's probe-manifest, and this
  // re-homes the source so the patch bucket's extract-all fans its bundled patches into the stack. Both
  // list mutations supersede the in-flight ROM staging via the stage-generation guards.
  const reclassifyArchiveToPatch = useCallback(
    (source: BinarySource) => {
      const sourceKey = getInputKey(source, effectiveInputs);
      const remainingInputs = effectiveInputs.filter((input) => getInputKey(input, effectiveInputs) !== sourceKey);
      const nextPatches = [...activePatches, source];
      const sourcePatchKey = getPatchKey(source, nextPatches);
      const alreadyStagedAsPatch = activePatches.some((patch) => getPatchKey(patch, nextPatches) === sourcePatchKey);
      emitSessionTrace("reclassify archive from ROM bucket to patch bucket", {
        alreadyStagedAsPatch,
        remainingInputCount: remainingInputs.length,
        sources: getTraceSourceSummaries([source], "Patch"),
      });
      updateInputs(remainingInputs);
      if (!alreadyStagedAsPatch) updatePatches(nextPatches);
    },
    [activePatches, effectiveInputs, emitSessionTrace, getInputKey, getPatchKey, updateInputs, updatePatches],
  );
  const { settleIdlePatchStaging, syncPatchFiles, syncRomInput, validatePatchesDeferred } = useInputStaging({
    machines: { inputStageMachine, patchStageMachine },
    report: { emitSessionTrace, onError, setSectionErrorMessage },
    rows: { getInputKey, getPatchKey, getStableInputInfo, mergeRomInput, reclassifyArchiveToPatch, updatePatches },
    session: {
      setInputStaging,
      setPatchInfoByKey,
      setPatchProgress,
      setPatchProgressByKey,
      setPatchValidationPending,
      setPatchStaging,
      setRomInputs,
    },
    stage: { getCurrentSnapshot: createStageSnapshot, stageInput, stagePatches, validatePatches },
  });

  const invalidatePatchDependentOutput = useCallback(
    (reason: string, details: Record<string, unknown> = {}) => {
      const hasExistingOutput = hasPendingDownload || pendingDownloadResultRef.current !== null;
      const invalidationNeeded = hasExistingOutput || busy;
      emitSessionTrace(
        invalidationNeeded
          ? `patch change; invalidating output (${reason})`
          : `patch change; output already clear (${reason})`,
        {
          hasExistingOutput,
          busy,
          hadPendingDownload: hasPendingDownload,
          ...details,
        },
      );
      if (!invalidationNeeded) return false;

      clearDismissibleErrors();
      setApplyQueued(false);
      if (busy) {
        cancelActiveOperation();
        clearActiveApplyProgress();
      }
      invalidateCompletedOutputState();
      return true;
    },
    [
      busy,
      cancelActiveOperation,
      clearActiveApplyProgress,
      clearDismissibleErrors,
      emitSessionTrace,
      hasPendingDownload,
      invalidateCompletedOutputState,
    ],
  );

  // Toggling a patch changes the bytes that an existing output represents. Retire that output and
  // leave the form ready for the user to apply the new On/Off state. A first toggle before any
  // output exists only changes the future run.
  useEffect(() => {
    const previous = previousPatchEnablementRef.current;
    const current = disabledPatchIds ?? new Set<string>();
    previousPatchEnablementRef.current = current;
    if (!previous || sameStringSet(previous, current) || !activePatches.length) return;

    patchChangePendingRef.current = true;
    setPatchChangePending(true);
    const invalidated = invalidatePatchDependentOutput("enablement changed", {
      disabledPatchCount: current.size,
    });
    // A failed apply leaves no output to retire, but its error describes the previous On/Off state.
    if (!invalidated) clearDismissibleErrors();
  }, [activePatches.length, clearDismissibleErrors, disabledPatchIds, invalidatePatchDependentOutput]);

  // Enablement changes alter the chain plan. Recheck both directions: disabled patches are skipped
  // from the run, while re-enabled patches need a fresh verdict before the next manual Apply.
  const previousDisabledPatchIdsRef = useRef<ReadonlySet<string> | null>(null);

  const previousDefaultPatchBasisRef = useRef<typeof defaultPatchBasis | null>(null);
  useEffect(() => {
    const previous = previousDefaultPatchBasisRef.current;
    previousDefaultPatchBasisRef.current = defaultPatchBasis;
    if (!previous || previous === defaultPatchBasis || !(validatePatches && activePatches.length)) return;
    patchChangePendingRef.current = true;
    setPatchChangePending(true);
    invalidatePatchDependentOutput("patch input rule changed", { defaultPatchBasis, previous });
    const generation = patchStageMachine.currentStageGeneration();
    emitSessionTrace("patch input rule changed; re-planning chain validation", {
      defaultPatchBasis,
      generation,
      previous,
    });
    validatePatchesDeferred(createStageSnapshot());
  }, [
    activePatches.length,
    createStageSnapshot,
    defaultPatchBasis,
    emitSessionTrace,
    invalidatePatchDependentOutput,
    patchStageMachine,
    validatePatches,
    validatePatchesDeferred,
  ]);

  useEffect(() => {
    const previous = previousDisabledPatchIdsRef.current;
    const current = disabledPatchIds ?? new Set<string>();
    previousDisabledPatchIdsRef.current = current;
    // Weave bootstrapping may seed its initial optional state after the first patch stage. That is
    // initial configuration, not a user edit, so it must not launch a competing validation pass.
    if (!previous) return;
    if (!(validatePatches && activePatches.length)) return;
    if (sameStringSet(previous, current)) return;
    const generation = patchStageMachine.currentStageGeneration();
    emitSessionTrace("patch enablement changed; running deferred validation", {
      disabledPatchCount: current.size,
      generation,
      previousDisabledPatchCount: previous.size,
    });
    validatePatchesDeferred(createStageSnapshot());
  }, [
    activePatches,
    createStageSnapshot,
    disabledPatchIds,
    emitSessionTrace,
    patchStageMachine,
    validatePatches,
    validatePatchesDeferred,
  ]);

  // Chain verdicts depend on order and membership. Reorders and removals skip the normal staging
  // pass when their existing sources are already prepared, so explicitly rerun the plan validation.
  const previousPatchOrderRef = useRef("");
  useEffect(() => {
    const order = getBinarySourceListStableIds(activePatches).join("|");
    const previous = previousPatchOrderRef.current;
    previousPatchOrderRef.current = order;
    if (!previous || previous === order) return;
    patchChangePendingRef.current = true;
    setPatchChangePending(true);
    invalidatePatchDependentOutput("list changed", {
      currentPatchCount: activePatches.length,
      previousPatchCount: previous.split("|").length,
    });
    const generation = patchStageMachine.currentStageGeneration();
    if (!(validatePatches && activePatches.length)) return;
    const previousIds = previous.split("|");
    const currentIds = order.split("|");
    const sameMembers =
      previousIds.slice().sort().join("|") === currentIds.slice().sort().join("|") && previous !== order;
    const removedPatch = currentIds.length < previousIds.length && previousIds.some((id) => !currentIds.includes(id));
    if (!(sameMembers || removedPatch)) return;
    const reason = sameMembers ? "order changed" : "patch removed";
    emitSessionTrace("patch list changed; re-planning chain validation", {
      currentPatchCount: currentIds.length,
      generation,
      previousPatchCount: previousIds.length,
      reason,
    });
    validatePatchesDeferred(createStageSnapshot());
  }, [
    activePatches,
    createStageSnapshot,
    emitSessionTrace,
    invalidatePatchDependentOutput,
    patchStageMachine,
    validatePatches,
    validatePatchesDeferred,
  ]);

  useEffect(() => {
    if (!patchChangePending || busy || hasPendingDownload || patchStaging || patchValidationPending) return;
    patchChangePendingRef.current = false;
    setPatchChangePending(false);
  }, [busy, hasPendingDownload, patchChangePending, patchStaging, patchValidationPending]);

  // One short debounce coalesces ROM and patch changes into a concurrent staging
  // pass. Read the latest snapshot at fire time and enqueue input first so patch
  // readiness evaluates against the staged target.
  useEffect(() => {
    if (!(stageInput || stagePatches)) return;
    // Identity by stable KEY, not raw name/size/lastModified signature: a source that was cleared and
    // re-added (even the exact same File) is minted a fresh key, so a re-add is detected as a real
    // change here even though the debounce swallowed the intermediate empty list.
    const currentInputKeys = effectiveInputs.map((source) => getInputKey(source, effectiveInputs));
    const currentPatchKeys = activePatches.map((source) => getPatchKey(source, activePatches));
    const sameKeyList = (left: string[], right: string[]) =>
      left.length === right.length && left.every((key, index) => key === right[index]);
    // Mark preparation pending before the debounce fires so a click queues
    // instead of running against unstaged sources. Work remains deferred.
    if (
      stageInput &&
      effectiveInputs.length > 0 &&
      (!sameKeyList(inputStageSyncRef.current.keys, currentInputKeys) ||
        inputStageSyncRef.current.settingsKey !== stageSettingsKey)
    ) {
      setInputStaging(true);
    }
    if (stagePatches && activePatches.length > 0) {
      const previousPatchKeys = new Set(patchStageSyncRef.current.keys);
      const hasNewPatch = currentPatchKeys.some((key) => !previousPatchKeys.has(key));
      const patchSettingsChanged = patchStageSyncRef.current.settingsKey !== stageSettingsKey;
      if (hasNewPatch || patchSettingsChanged) setPatchStaging(true);
    }
    // Staging an emptied list makes the workflow release the sources it staged for that list.
    const dispatchStageClear = (
      role: "input" | "patch",
      previousCount: number,
      clear: () => Promise<unknown> | undefined,
    ) => {
      emitSessionTrace(`${role} staging clear dispatched`, { previousCount });
      void clear()?.catch((error) => {
        const normalizedError = toError(error);
        if (isWorkflowDisposedError(normalizedError)) return;
        emitSessionTrace(`${role} staging clear failed`, {
          message: normalizedError.message,
          name: normalizedError.name,
        });
        logUiError(`${role === "input" ? "Input" : "Patch"} staging clear failed`, normalizedError);
        onError?.(normalizedError);
      });
    };
    const syncInputStage = () => {
      const previousSync = inputStageSyncRef.current;
      const inputsChanged = !sameKeyList(previousSync.keys, currentInputKeys);
      const settingsChanged = previousSync.settingsKey !== stageSettingsKey;
      if (!effectiveInputs.length) {
        const shouldClearStagedInput = previousSync.inputs.length > 0;
        inputStageSyncRef.current = {
          inputs: [],
          keys: [],
          settingsKey: stageSettingsKey,
        };
        inputStageMachine.invalidateStage();
        setInputStaging(false);
        setRomInputs([]);
        if (shouldClearStagedInput) {
          dispatchStageClear("input", previousSync.inputs.length, () =>
            stageInput?.(createStageSnapshot(), {
              onChecksum: () => undefined,
              onProgress: () => undefined,
              onState: () => undefined,
            }),
          );
        }
      } else if (inputsChanged || settingsChanged) {
        const previousInputs = previousSync.inputs.slice();
        inputStageSyncRef.current = {
          inputs: effectiveInputs.slice(),
          keys: currentInputKeys,
          settingsKey: stageSettingsKey,
        };
        syncRomInput(createStageSnapshot(), previousInputs);
      }
    };
    const clearPatchStage = (previousPatchCount: number) => {
      patchStageSyncRef.current = {
        inputs: effectiveInputs.slice(),
        keys: [],
        patches: [],
        settingsKey: stageSettingsKey,
      };
      patchStageMachine.invalidateStage();
      setPatchStaging(false);
      setPatchProgress(null);
      setPatchProgressByKey({});
      if (previousPatchCount > 0) {
        dispatchStageClear("patch", previousPatchCount, () =>
          stagePatches?.(createStageSnapshot(), { onProgress: () => undefined }),
        );
      }
    };
    const syncPatchStage = () => {
      const previousSync = patchStageSyncRef.current;
      const inputsChanged = !sameBinarySourceLists(previousSync.inputs, effectiveInputs);
      const patchesChanged = !sameKeyList(previousSync.keys, currentPatchKeys);
      // Reordering and removing patches only rearrange/drop files already staged in OPFS;
      // as long as no current patch is new, there is nothing to (re-)stage - just record order.
      const previousPatchKeys = new Set(previousSync.keys);
      const noNewPatches = patchesChanged && currentPatchKeys.every((key) => previousPatchKeys.has(key));
      // Appending patches keeps the existing prefix staged; only the new tail needs work.
      const patchesAppended =
        patchesChanged &&
        currentPatchKeys.length > previousSync.keys.length &&
        previousSync.keys.every((key, index) => currentPatchKeys[index] === key);
      const previousPatchCount = previousSync.patches.length;
      const settingsChanged = previousSync.settingsKey !== stageSettingsKey;
      if (!(inputsChanged || patchesChanged || settingsChanged)) {
        settleIdlePatchStaging();
        return;
      }
      if (!activePatches.length) {
        clearPatchStage(previousPatchCount);
        return;
      }

      patchStageSyncRef.current = {
        inputs: effectiveInputs.slice(),
        keys: currentPatchKeys,
        patches: activePatches.slice(),
        settingsKey: stageSettingsKey,
      };
      const skipForInputOnlyChange = inputsChanged && !patchesChanged && !settingsChanged;
      const skipForReorderOrRemove = noNewPatches && !inputsChanged && !settingsChanged;
      // A single in-place replace (same length, exactly one slot swapped): re-stage just that
      // slot so the untouched cards keep their resolved state + verdicts. Multi-slot swaps fall
      // back to the full re-stage below (matching the controller's clear-and-re-add).
      const inPlaceReplaceIndices =
        patchesChanged && !inputsChanged && !settingsChanged && currentPatchKeys.length === previousSync.keys.length
          ? currentPatchKeys.flatMap((key, index) => (key === previousSync.keys[index] ? [] : [index]))
          : [];
      const singleReplaceIndex = inPlaceReplaceIndices.length === 1 ? (inPlaceReplaceIndices[0] ?? -1) : -1;
      if (skipForReorderOrRemove) {
        emitSessionTrace("patch reorder/remove skipped re-stage", { patchCount: activePatches.length });
        settleIdlePatchStaging();
        return;
      }
      if (skipForInputOnlyChange) return;

      // An input-only change re-runs the deferred validation from syncRomInput's completion
      // (race-free - after the ROM is staged and patch targets resolve), so it is skipped here.
      if (singleReplaceIndex >= 0) {
        emitSessionTrace("patch replaced in place; re-staging one slot", {
          index: singleReplaceIndex,
          patchCount: activePatches.length,
        });
        syncPatchFiles(createStageSnapshot(), { freshIndices: new Set([singleReplaceIndex]) });
        return;
      }
      const freshFromIndex = patchesAppended && !inputsChanged && !settingsChanged ? previousPatchCount : 0;
      if (freshFromIndex > 0) {
        emitSessionTrace("patch append staged incrementally", {
          freshFromIndex,
          patchCount: activePatches.length,
        });
      }
      syncPatchFiles(createStageSnapshot(), { freshFromIndex });
    };
    const handle = setTimeout(() => {
      if (stageInput) syncInputStage();
      if (stagePatches) syncPatchStage();
    }, STAGE_COALESCE_WINDOW_MS);
    return () => clearTimeout(handle);
  }, [
    activePatches,
    createStageSnapshot,
    effectiveInputs,
    emitSessionTrace,
    getInputKey,
    getPatchKey,
    inputStageMachine,
    onError,
    patchStageMachine,
    stageInput,
    stagePatches,
    stageSettingsKey,
    settleIdlePatchStaging,
    syncPatchFiles,
    syncRomInput,
    setInputStaging,
    setPatchProgress,
    setPatchProgressByKey,
    setPatchStaging,
    setRomInputs,
  ]);

  const localUiStoreController = useLiveStoreController(localUiState);
  const localStackStoreController = useLiveStoreController(localStackState);
  const localOutputStoreController = useLiveStoreController(localOutputState);
  const localNoticeStoreController = useLiveStoreController(localNoticeState);

  const inputUiActions = useInputUiController({
    actions: {
      clearDismissibleErrors,
      emitSessionTrace,
      invalidateCompletedOutputState,
      invalidatePatchStage: patchStageMachine.invalidateStage,
      setChecksumOverrideChecked,
      setErrorMessage,
      setFailurePlacement,
      setOutputErrorMessage,
      setPatchProgress,
      setPatchProgressByKey,
      setPatchStaging,
      setProgress,
      setRomInputs,
      updateInputs,
      updatePatches,
    },
    state: { activePatches, effectiveInputs, failurePlacement, outputErrorMessage, romInputs },
  });
  const localUiController = useMemo(
    () => ({
      ...inputUiActions,
      getState: localUiStoreController.getState,
      subscribe: localUiStoreController.subscribe,
    }),
    [inputUiActions, localUiStoreController],
  );
  const patchStackActions = usePatchStackController({
    actions: {
      createStageSnapshot,
      getPatchKey,
      invalidatePatchDependentOutput,
      onError,
      setPatchInfoByKey,
      setPatchOption,
      setPatchTarget,
      setSectionErrorMessage,
      updatePatches,
    },
    state: { activePatches },
  });
  const localStackController = useMemo(
    () => ({
      ...patchStackActions,
      getState: localStackStoreController.getState,
      subscribe: localStackStoreController.subscribe,
    }),
    [patchStackActions, localStackStoreController],
  );
  // Every save of the pending output - the automatic one after Apply and each later tap - marks it
  // saved, so the button can say "Download again" instead of looking like the first download.
  const downloadOutputAndMarkSaved = useCallback<typeof downloadOutput>(
    async (result, fileName, options) => {
      await downloadOutput(result, fileName, options);
      if (pendingDownloadResultRef.current === result) setPendingDownloadSaved(true);
    },
    [downloadOutput, setPendingDownloadSaved],
  );
  const applyDownloadOrchestration = useApplyDownloadOrchestration({
    lifecycle: {
      cancelActiveOperation,
      clearActiveApplyProgress,
      clearDismissibleErrors,
      disposeActiveOutput,
      getPatchKey,
      getStableInputInfo,
      invalidateCompletedOutputState,
      mergeRomInput,
      rememberAbortController,
      rememberActiveOutputCleanup,
      resetCompletedOutputState,
      setApplyQueued,
      markChecksumOverrideUsed,
      setPendingDownloadReadyFileName,
      selectTestView: onSelectView ? () => onSelectView("test") : undefined,
    },
    refs: {
      activeAbortControllerRef,
      applyExecutionTimingRef,
      pendingDownloadFileNameRef,
      pendingDownloadResultRef,
      patchChangePendingRef,
    },
    request: {
      activePatches,
      activePatchOptions,
      activeSettings,
      applyQueueBlocked,
      applyQueued,
      busy,
      canQueueApply,
      canStartApply,
      checksumOverrideChecked,
      containerInputsEnabled,
      defaultPatchBasis,
      effectiveInputs,
      effectiveResolvedOutputName,
      hasPendingDownload,
      hasStrictInputChecksumMismatch,
      pendingDownloadFileName,
      requestedCompression,
      requestedOutputName,
      resolvedThreads,
    },
    session,
    workflow: { applyPatches, downloadOutput: downloadOutputAndMarkSaved, onApplyComplete, onError, onProgress },
  });
  const localOutputController = useMemo(
    () => ({
      ...applyDownloadOrchestration,
      getState: localOutputStoreController.getState,
      setDisplayFileName: (value: string) => {
        // The field keeps what was typed; resolvePendingDownloadFileName treats a name that
        // sanitizes to empty (":::") as automatic, matching setApplyOutputName.
        const nextOutputName = getRequestedOutputName(value);
        clearDismissibleErrors();
        setOutputName(value);
        setOutputNameEdited(!!nextOutputName);
        if (pendingDownloadResultRef.current && hasPendingDownload) {
          setPendingDownloadReadyFileName(
            resolvePendingDownloadFileName({
              automaticOutputName: automaticDisplayOutputName,
              fallbackOutputName: effectiveResolvedOutputName,
              preferAutomaticName: isPendingResultManuallyNamed,
              requestedOutputName: nextOutputName,
              resultOutputName: pendingDownloadResultRef.current.output.fileName,
            }),
          );
        }
        commitSettings({
          ...activeSettings,
          output: { ...activeSettings.output, outputName: nextOutputName },
        });
      },
      /**
       * Switching the naming source discards any hand-typed name: the point of
       * the toggle is to pick which automatic name is used, and a manual name
       * would hide the result of the switch.
       */
      setUseIdentifiedName: (on: boolean) => {
        clearDismissibleErrors();
        setOutputName("");
        setOutputNameEdited(false);
        commitSettings({
          ...activeSettings,
          output: { ...activeSettings.output, identifiedName: on, outputName: undefined },
        });
      },
      setOutputCompression: (value: string) => {
        setOutputCompressionEdited(true);
        // The output format never changes the input checks, so it keeps the "apply anyway" override.
        updateSettings(
          {
            ...activeSettings,
            output: {
              ...activeSettings.output,
              compression: value as "auto" | CompressionFormat,
            },
          },
          true,
        );
      },
      setOutputCompressOption: (key: string, value: string, updates?: Record<string, string>) => {
        // Per-job override of a flat compression setting (zipCodec, compressionProfile, …)
        // the run already reads; leaves the persisted Settings untouched.
        updateSettings({ ...activeSettings, ...(updates || { [key]: value }) });
      },
      setOutputHeader: (value: "auto" | "keep" | "strip") => {
        updateSettings({
          ...activeSettings,
          output: { ...activeSettings.output, header: value },
        });
      },
      subscribe: localOutputStoreController.subscribe,
    }),
    [
      activeSettings,
      applyDownloadOrchestration,
      automaticDisplayOutputName,
      clearDismissibleErrors,
      commitSettings,
      effectiveResolvedOutputName,
      hasPendingDownload,
      isPendingResultManuallyNamed,
      localOutputStoreController,
      setPendingDownloadReadyFileName,
      setOutputName,
      setOutputNameEdited,
      updateSettings,
    ],
  );
  useEffect(() => {
    if (!applyQueued) return;
    if (busy || hasPendingDownload) {
      setApplyQueued(false);
      return;
    }
    if (!canQueueApply || applyQueueBlocked) {
      setApplyQueued(false);
      return;
    }
    if (!canStartApply) return;
    void localOutputController.runPrimaryAction();
  }, [applyQueued, applyQueueBlocked, busy, canQueueApply, canStartApply, hasPendingDownload, localOutputController]);
  const localNoticeController = useMemo(
    (): NoticeController => ({
      dismiss: () => {
        setFailurePlacement(null);
        setErrorMessage("");
      },
      getState: localNoticeStoreController.getState,
      subscribe: localNoticeStoreController.subscribe,
    }),
    [localNoticeStoreController, setErrorMessage],
  );

  return {
    canStartApply,
    getRunInput: () => ({ ...createStageSnapshot(), patchOptions: activePatchOptions }),
    localNoticeController,
    localOutputController,
    localStackController,
    localUiController,
  };
};

export { inertOutputController, inertStackController, useLocalApplyPatchFormSession };
