import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isCompressionFormat } from "../../lib/compression/container-format-registry.ts";
import type { TrimMode } from "../../lib/trim/trim-output-name.ts";
import { throwIfAborted } from "../../lib/errors.ts";
import { emitTraceLog } from "../../lib/logging.ts";
import type {
  BrowserTrimResult,
  CreateSettings,
  TrimWorkflow,
  WorkflowProgress,
} from "../../platform/browser/browser-api.ts";
import { formatCodedErrorForDisplay, getErrorCode } from "../../presentation/errors.ts";
import { createBrowserLocalizer } from "../../presentation/localization/index.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { identifiedOutputBaseName, sameIdentification } from "../../presentation/identify-title.ts";
import type { TrimWorkflowSourceState } from "../../types/trim-workflow.ts";
import { useCandidateSelection } from "./candidate-selection.tsx";
import { buildOutputCompressionPanel } from "./components/ds/compress-panel.tsx";
import { Notice } from "./components/ds/feedback.tsx";
import { InfoPopover } from "./components/ds/layout.tsx";
import { StageStatus, stageBarValue } from "./components/ds/staging-meta.tsx";
import { buildCompressPanel } from "./compress-options.ts";
import { getFileInputAcceptAttributes } from "./file-input-accept";
import { useInputSelectionHandler } from "./input-selection-handler.ts";
import { createCompressionTypeOptions, createTrimOutputOptions } from "./output-view-model.ts";
import type { BinarySource } from "./patcher-form.ts";
import type { CandidateSelectionPrompt, TrimPatchFormProps, TrimPatchFormSettings } from "./public-types.ts";
import {
  getCreateSettingsOutputName,
  getDefaultCompressionMode,
  toCreateWorkflowSettings,
  useCreateSettings,
  useRomWeaverSettings,
  useRomWeaverAssetBaseUrl,
  useUiLocalizer,
} from "./settings-context.tsx";
import { createTrimAgentActions, describeTrimState } from "./trim-form-agent.ts";
import {
  createTrimCompressSource,
  getRequestedOutputFormat,
  getTrimReadiness,
  getTrimSourceStaging,
  resolveTrimMode,
} from "./trim-form-state.ts";
import { TrimPatchFormView, type TrimPatchFormViewModel } from "./trim-form-view.tsx";
import { TrimModeToggle } from "./trim-mode-toggle.tsx";
import { SendFilesButton } from "./send-files-button.tsx";
import { type CompletedTrimOutput, TrimOutputAction, TrimOutputInfo } from "./trim-output-action.tsx";
import {
  getSourceExtension,
  getTrimOutputExtension,
  resolveTrimOutputNames,
  resolveTrimOutputPlan,
} from "./trim-output-plan.ts";
import { describeTrimRun, getTrimRunKind } from "./trim-run-summary.ts";
import { TRIM_PLATFORM_SUMMARY, TRIM_SUPPORTED_FILES } from "./trim-supported-files.ts";
import { getTrimWarning } from "./trim-warning.ts";
import {
  getRomDropNotice,
  getRomDropNoticeLevel,
  routeSingleRom,
  selectRomDropCandidate,
} from "./unified-drop-routing.ts";
import { useBusyDropNotice } from "./use-busy-drop-notice.tsx";
import { useRunIdentifiedTitle } from "./use-run-identified-title.ts";
import { getReactBinarySourceFileName } from "./workflow-adapters.ts";
import {
  markCompressionStart,
  usePageDropForwarder,
  useQueuedRunEffect,
  useWorkbenchActivity,
  useWorkflowResetActions,
} from "./workflow-form-effects.ts";
import {
  createReactWorkflowId,
  createSettingsDependencyKey,
  formatOptionalElapsedMs,
  getSourceNoticeLevel,
  getSourceNoticeMessage,
  hasSourceQueueWarning,
  isDismissibleWorkflowError,
  mergeSettingsWithOutput,
} from "./workflow-form-utils.ts";
import { loadBrowserApi } from "./workflow-loader.ts";
import {
  createIndeterminateWorkflowProgress,
  createWaitingWorkflowProgress,
  toWorkflowChecksumProgressProps,
  toWorkflowFileProgressProps,
  useActiveAbortController,
  useDisposableWorkflowOutput,
  useWorkflowProgressState,
} from "./workflow-run-hooks.ts";
import { deriveWorkflowRunTiming, useWorkflowRunLifecycle } from "./workflow-run-lifecycle.ts";
import { useAgentWorkflow } from "../../webapp/agent/workflow-registry.ts";

type BrowserTrimWorkflow = InstanceType<typeof TrimWorkflow>;
type TrimMessagePlacement = "output" | "source";

const TrimNotice = ({
  id,
  level,
  message,
  onDismiss,
  onRetry,
}: {
  id: string;
  level: "error" | "warn";
  message: string;
  onDismiss?: () => void;
  onRetry?: () => void;
}) =>
  message ? (
    <Notice copyDetails id={id} level={level} onDismiss={onDismiss} onRetry={onRetry}>
      {message}
    </Notice>
  ) : null;

const TrimOutputNotice = ({
  errorCode,
  message,
  onDismiss,
  onRetry,
  runKind,
  runSummary,
}: {
  errorCode: string;
  message: string;
  onDismiss?: () => void;
  onRetry: () => void;
  runKind: ReturnType<typeof getTrimRunKind>;
  runSummary: string;
}) => (
  <>
    {runSummary ? (
      <Notice id="trim-builder-run-summary" level={runKind === "unsupported" ? "warn" : "info"}>
        {runSummary}
      </Notice>
    ) : null}
    <TrimNotice
      id="trim-builder-row-error-message"
      level={errorCode === "AMBIGUOUS_SELECTION" ? "warn" : "error"}
      message={message}
      onRetry={onRetry}
      onDismiss={onDismiss}
    />
  </>
);

const buildTrimSourceItems = ({
  checksumProps,
  onRemove,
  resolvedSourceFileName,
  source,
  sourceState,
  stageBytes,
  stageLabel,
  stagePct,
  staging,
}: {
  checksumProps: ReturnType<typeof toWorkflowChecksumProgressProps>;
  onRemove: () => void;
  resolvedSourceFileName: string;
  source: BinarySource | null;
  sourceState: TrimWorkflowSourceState | null;
  stageBytes?: number;
  stageLabel: string;
  stagePct: number | null;
  staging: boolean;
}): TrimPatchFormViewModel["sourceStep"]["items"] => {
  if (!source) return [];
  return [
    {
      card: {
        extract: {
          fileName: resolvedSourceFileName,
          fileSize: sourceState?.size,
          parentCompressions: sourceState?.parentCompressions,
          timing: formatOptionalElapsedMs(sourceState?.decompressionTimeMs),
        },
        meta: staging ? (
          <>
            {typeof stageBytes === "number" ? <span className="fsize mono">{formatByteSize(stageBytes)}</span> : null}
            <StageStatus id="trim-input-stage" label={stageLabel} percent={stagePct} />
          </>
        ) : undefined,
        onRemove,
        panels: {
          ...(sourceState?.identification ? { identification: sourceState.identification } : {}),
          identifyPending: staging,
          info: {
            bytes: stageBytes,
            checksums: sourceState?.checksums,
            defaultOpen: false,
            progress: checksumProps,
            timing: formatOptionalElapsedMs(sourceState?.checksumTimeMs),
            trim: sourceState?.romProbe?.trim,
          },
        },
        removeLabel: "Clear ROM",
        stageBar: stageBarValue(staging, stagePct),
        state: hasSourceQueueWarning(sourceState) ? "bad" : sourceState?.status === "ready" ? "ok" : undefined,
      },
      id: "trim-input-card",
    },
  ];
};

const getProgressDetails = (event: WorkflowProgress): Record<string, unknown> =>
  event.details && typeof event.details === "object" && !Array.isArray(event.details)
    ? (event.details as Record<string, unknown>)
    : {};

const shouldRunTrim = ({
  source,
  trimQueueBlocked,
  trimPreparationPending,
  trimReady,
  setTrimQueued,
}: {
  source: BinarySource | null;
  trimQueueBlocked: boolean;
  trimPreparationPending: boolean;
  trimReady: boolean;
  setTrimQueued: (queued: boolean) => void;
}) => {
  if (!source) return false;
  if (trimQueueBlocked) {
    setTrimQueued(false);
    return false;
  }
  if (trimPreparationPending && !trimReady) {
    setTrimQueued(true);
    return false;
  }
  return trimReady;
};

const handleTrimRunClick = ({
  abortActiveOperation,
  busy,
  setTrimQueued,
  setWarningOpen,
  source,
  startTrim,
}: {
  abortActiveOperation: () => void;
  busy: boolean;
  setTrimQueued: (queued: boolean) => void;
  setWarningOpen: (open: boolean) => void;
  source: BinarySource | null;
  startTrim: () => void;
}) => {
  if (busy) {
    setTrimQueued(false);
    abortActiveOperation();
    return;
  }
  if (!source) return;
  // The warning is informational: the run starts (or queues) now and the dialog never gates it.
  setWarningOpen(true);
  startTrim();
};

const downloadCompletedTrimOutput = async ({
  completedOutput,
  notifyError,
  onSaveStarted,
  setOutputWorkflowMessage,
}: {
  completedOutput: CompletedTrimOutput;
  notifyError: (error: Error) => void;
  onSaveStarted: (saveAs: CompletedTrimOutput["saveAs"]) => void;
  setOutputWorkflowMessage: (error: Error) => void;
}) => {
  try {
    await completedOutput.saveAs({ interactive: true });
    onSaveStarted(completedOutput.saveAs);
  } catch (error) {
    const normalizedError = error instanceof Error ? error : new Error(String(error));
    setOutputWorkflowMessage(normalizedError);
    notifyError(normalizedError);
  }
};

const assertTrimCandidateSelected = (trimWorkflow: BrowserTrimWorkflow) => {
  if (trimWorkflow.getInput()?.status !== "ready" || !trimWorkflow.getInput()?.selectedCandidateId) {
    throw new Error("Trim source requires candidate selection");
  }
};

const toCompletedTrimOutput = (result: BrowserTrimResult): CompletedTrimOutput => ({
  fileName: result.output.fileName,
  getBlob: result.output.getBlob,
  inputSize: result.sizeSummary?.inputSize,
  rawSize: result.sizeSummary?.rawSize,
  saveAs: result.output.saveAs,
  size: result.sizeSummary?.outputSize ?? result.output.size,
});

const setFallbackTrimInput = async ({
  source,
  sourceFileName,
  trace,
  trimWorkflow,
  usingStagedWorkflow,
}: {
  source: BinarySource;
  sourceFileName: string;
  trace: (message: string, details?: Record<string, unknown>) => void;
  trimWorkflow: BrowserTrimWorkflow;
  usingStagedWorkflow: boolean;
}) => {
  if (usingStagedWorkflow) return;
  trace("run.fallback-set-input.start", { sourceName: sourceFileName, workflowId: trimWorkflow.id });
  await trimWorkflow.setInput(source);
  trace("run.fallback-set-input.finish", { input: trimWorkflow.getInput(), workflowId: trimWorkflow.id });
};

const startTrimRun = ({
  runTrim,
  setTrimQueued,
  sourceStaging,
}: {
  runTrim: () => Promise<void>;
  setTrimQueued: (queued: boolean) => void;
  sourceStaging: boolean;
}) => {
  if (sourceStaging) {
    setTrimQueued(true);
    return;
  }
  void runTrim();
};

const createTrimSourceNotice = ({
  clearWorkflowMessage,
  errorCode,
  message,
  messageDismissible,
  runtimeSourceNoticeVisible,
  sourceNoticeMessage,
  sourceState,
}: {
  clearWorkflowMessage: () => void;
  errorCode: string;
  message: string;
  messageDismissible: boolean;
  runtimeSourceNoticeVisible: boolean;
  sourceNoticeMessage: string;
  sourceState: TrimWorkflowSourceState | null;
}) => (
  <TrimNotice
    id="trim-builder-source-error-message"
    level={
      runtimeSourceNoticeVisible
        ? errorCode === "AMBIGUOUS_SELECTION"
          ? "warn"
          : "error"
        : getSourceNoticeLevel(sourceState)
    }
    message={runtimeSourceNoticeVisible ? message : sourceNoticeMessage}
    onDismiss={runtimeSourceNoticeVisible && messageDismissible ? clearWorkflowMessage : undefined}
  />
);

type InternalTrimPatchFormProps = TrimPatchFormProps & {
  trimWorkflow?: typeof TrimWorkflow;
};

type PendingTrimDrop = ReturnType<typeof routeSingleRom>;

const renderDropNotice = (routing: PendingTrimDrop | null, localizer: ReturnType<typeof useUiLocalizer>) => {
  const message = routing ? getRomDropNotice(routing, localizer) : "";
  return routing && message ? (
    <Notice id="trim-builder-input-notice" level={getRomDropNoticeLevel(routing)}>
      {message}
    </Notice>
  ) : null;
};

const formatRunTiming = (elapsedMs: number | null) => formatOptionalElapsedMs(elapsedMs ?? undefined);

/** The output format and names the staged ROM and the settings resolve to. */
const useTrimOutput = ({
  busy,
  configuredFormat,
  configuredSettings,
  hasOutput,
  isFormatEdited,
  mode,
  pickedFormat,
  settings,
  source,
  sourceState,
  typedOutputName,
}: {
  busy: boolean;
  configuredFormat: TrimPatchFormProps["outputFormat"];
  configuredSettings: Parameters<typeof getCreateSettingsOutputName>[0];
  hasOutput: boolean;
  isFormatEdited: boolean;
  mode: ReturnType<typeof resolveTrimMode>;
  pickedFormat: string;
  settings: TrimPatchFormSettings;
  source: BinarySource | null;
  sourceState: TrimWorkflowSourceState | null;
  typedOutputName: string;
}) => {
  const sourceFileName = getReactBinarySourceFileName(source, "ROM");
  const resolvedSourceFileName = sourceState?.fileName || sourceFileName;
  const requestedConfiguredFormat = getRequestedOutputFormat({
    configuredFormat,
    isEdited: isFormatEdited,
    pickedFormat,
  });
  const { isOfferedOutputFormat, rawOutputFormat, resolvedOutputFormat, xisoInput } = resolveTrimOutputPlan({
    requestedFormat: requestedConfiguredFormat,
    settings,
    sourceFileName: resolvedSourceFileName,
    sourceState,
  });
  const configuredOutputName = getCreateSettingsOutputName(configuredSettings);
  const identifiedOutputTitle = useRunIdentifiedTitle(
    identifiedOutputBaseName(sourceState?.identification),
    busy || hasOutput,
  );
  const useIdentifiedOutputName = settings.output?.identifiedName !== false;
  const { executionOutputName, resolvedOutputName } = resolveTrimOutputNames({
    configuredOutputName,
    identifiedTitle: useIdentifiedOutputName ? identifiedOutputTitle : null,
    mode,
    outputFormat: resolvedOutputFormat,
    settings,
    source,
    sourceFileName: resolvedSourceFileName,
    typedOutputName,
    uploadedFileName: sourceFileName,
  });
  return {
    executionOutputName,
    identifiedOutputTitle,
    isOfferedOutputFormat,
    rawOutputFormat,
    resolvedOutputFormat,
    resolvedOutputName,
    resolvedSourceFileName,
    sourceFileName,
    useIdentifiedOutputName,
    xisoInput,
  };
};

function TrimPatchForm(props: TrimPatchFormProps) {
  const internalProps = props as InternalTrimPatchFormProps;
  const trimWorkflowOverride = internalProps.trimWorkflow;
  const storedSettings = useRomWeaverSettings();
  const createSettings = useCreateSettings();
  // Create hands back the bare file for the shipped "zip/special" default, but a trimmed copy follows the
  // saved Download format as written (NDS and XISO default to ZIP), so keep the stored mode.
  const providerSettings = useMemo<TrimPatchFormSettings>(
    () => ({ ...createSettings, defaultCompression: getDefaultCompressionMode(storedSettings) }),
    [createSettings, storedSettings],
  );
  const providerAssetBaseUrl = useRomWeaverAssetBaseUrl();
  const localizer = useUiLocalizer();
  const resolvedAssetBaseUrl = props.assetBaseUrl || providerAssetBaseUrl;
  const cancelSelectionRef = useRef<(request: CandidateSelectionPrompt) => void>(() => undefined);
  const { candidateSelectionDialog, selectFile } = useCandidateSelection({
    onCancelSelection: (request) => cancelSelectionRef.current(request),
  });
  // id matches webapp-root's `currentView` so root routing targets the active tab.
  useInputSelectionHandler("trim", selectFile);
  const [internalSource, setInternalSource] = useState<BinarySource | null>(props.defaultSource || null);
  const [internalSettings, setInternalSettings] = useState<TrimPatchFormSettings>(() =>
    mergeSettingsWithOutput(providerSettings, props.defaultSettings),
  );
  const [internalOutputFormat, setInternalOutputFormat] = useState(props.defaultOutputFormat || "");
  const [outputFormatEdited, setOutputFormatEdited] = useState(
    props.outputFormat !== undefined || !!props.defaultOutputFormat,
  );
  const [busy, setBusy] = useState(false);
  const [trimQueued, setTrimQueued] = useState(false);
  const [sourceStaging, setSourceStaging] = useState(false);
  const [warningOpen, setWarningOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [messageDismissible, setMessageDismissible] = useState(false);
  const [messagePlacement, setMessagePlacement] = useState<TrimMessagePlacement | null>(null);
  const [dropNoticeRouting, setDropNoticeRouting] = useState<PendingTrimDrop | null>(null);
  const [errorCode, setErrorCode] = useState("");
  const [sourceState, setSourceState] = useState<TrimWorkflowSourceState | null>(null);
  const { clearCompletedOutput, completedOutput, disposeActiveOutput, rememberOutputDispose, setCompletedOutput } =
    useDisposableWorkflowOutput<CompletedTrimOutput>();
  const { abortActiveOperation, activeAbortControllerRef, rememberAbortController } = useActiveAbortController();
  const { clearProgressForStage, createProgressHandler, progress, reportProgressEvent, setProgress } =
    useWorkflowProgressState({
      onProgress: props.onProgress,
    });
  const [completedCompressionTimeMs, setCompletedCompressionTimeMs] = useState<number | null>(null);
  const [completedTrimTimeMs, setCompletedTrimTimeMs] = useState<number | null>(null);
  const [outputName, setOutputName] = useState("");
  /** The user's mode pick, kept only for the source it was made on; otherwise detection decides. */
  const [modeChoice, setModeChoice] = useState<{ mode: TrimMode; source: BinarySource } | null>(null);
  const stagedTrimWorkflowRef = useRef<BrowserTrimWorkflow | null>(null);
  const stagedTrimWorkflowGenerationRef = useRef(0);
  const stagedTrimWorkflowReadyRef = useRef<Promise<void> | null>(null);
  const trimExecutionTimingRef = useRef<{ compressionStartedAt: number | null; trimStartedAt: number | null }>({
    compressionStartedAt: null,
    trimStartedAt: null,
  });
  const workflowIdRef = useRef(createReactWorkflowId("react-trim"));

  const source = props.source === undefined ? internalSource : props.source;
  const settings = props.settings || internalSettings || providerSettings;
  const settingsLanguage = (settings as { language?: string }).language;
  const traceSettingsRef = useRef(settings);
  const onErrorRef = useRef(props.onError);
  useEffect(() => {
    traceSettingsRef.current = settings;
    onErrorRef.current = props.onError;
  }, [props.onError, settings]);
  const emitTrimFormTrace = useCallback((message: string, details: Record<string, unknown> = {}) => {
    const traceSettings = traceSettingsRef.current;
    emitTraceLog(
      {
        logLevel: traceSettings.logging?.level,
        namespace: "react:trim-form",
        onLog: traceSettings.logging?.sink,
      },
      message,
      details,
    );
  }, []);
  const clearWorkflowMessage = useCallback(() => {
    setErrorCode("");
    setMessage("");
    setMessageDismissible(false);
    setMessagePlacement(null);
  }, []);
  const setWorkflowMessage = useCallback(
    (placement: TrimMessagePlacement, error: Error) => {
      const code = getErrorCode(error);
      setErrorCode(code);
      setMessage(formatCodedErrorForDisplay(error, createBrowserLocalizer(settingsLanguage)));
      setMessageDismissible(isDismissibleWorkflowError(code));
      setMessagePlacement(placement);
    },
    [settingsLanguage],
  );
  const setOutputWorkflowMessage = useCallback(
    (error: Error) => setWorkflowMessage("output", error),
    [setWorkflowMessage],
  );
  const restoreAvailable = sourceState?.restoreSupported === true;
  const mode = resolveTrimMode(sourceState, modeChoice, source);
  const createInitialProgress = useCallback(
    () =>
      createIndeterminateWorkflowProgress({
        label: mode === "restore" ? "Restoring padding..." : "Trimming...",
        role: "worker",
        stage: "trim",
      }),
    [mode],
  );
  const notifyError = useCallback((error: Error) => onErrorRef.current?.(error), []);
  const formDisabled = !!props.disabled || busy;
  // Only a failure to load the ROM blocks a run. After a failed run, the next one is the retry.
  const sourceFailed = messagePlacement === "source" && !!message;
  const { actionDisabled, trimPreparationPending, trimQueueBlocked, trimReady, trimSourceEmpty } = getTrimReadiness({
    busy,
    disabled: !!props.disabled,
    hasOutput: !!completedOutput,
    progressStage: progress?.stage,
    source,
    sourceFailed,
    sourceStaging,
    sourceState,
    trimQueued,
  });
  const {
    executionOutputName,
    isOfferedOutputFormat,
    rawOutputFormat,
    resolvedOutputFormat,
    resolvedOutputName,
    resolvedSourceFileName,
    sourceFileName,
    useIdentifiedOutputName,
    identifiedOutputTitle,
    xisoInput,
  } = useTrimOutput({
    busy,
    configuredFormat: props.outputFormat,
    configuredSettings: props.settings || props.defaultSettings || providerSettings,
    hasOutput: !!completedOutput,
    isFormatEdited: outputFormatEdited,
    mode,
    pickedFormat: internalOutputFormat,
    settings,
    source,
    sourceState,
    typedOutputName: outputName,
  });
  const latestStagingSettingsKey = createSettingsDependencyKey({ input: settings.input });
  // Each run sends its own threads and log level, so they never restage the ROM. A restaging
  // setting applies only after the active run ends. Restaging would stop that run.
  const stagingSettingsKeyRef = useRef(latestStagingSettingsKey);
  if (!busy) stagingSettingsKeyRef.current = latestStagingSettingsKey;
  const stagingSettingsKey = stagingSettingsKeyRef.current;
  const stagingSettings = useMemo(
    () =>
      toCreateWorkflowSettings(
        {
          input: settings.input,
          logging: settings.logging,
          output: { compression: "none" },
          workers: settings.workers,
        } as CreateSettings,
        "",
        props.threads,
      ),
    [props.threads, settings.input, settings.logging, settings.workers],
  );
  const stagingSettingsRef = useRef(stagingSettings);
  useEffect(() => {
    stagingSettingsRef.current = stagingSettings;
  }, [stagingSettings]);

  useEffect(() => {
    if (props.settings !== undefined) return;
    setInternalSettings(mergeSettingsWithOutput(providerSettings, props.defaultSettings));
  }, [props.defaultSettings, props.settings, providerSettings]);

  const clearCompletedRunState = useCallback(() => {
    setCompletedCompressionTimeMs(null);
    clearCompletedOutput();
    setCompletedTrimTimeMs(null);
    trimExecutionTimingRef.current = { compressionStartedAt: null, trimStartedAt: null };
  }, [clearCompletedOutput]);
  const resetWorkflowOutput = useWorkflowResetActions({
    clearCompleted: clearCompletedRunState,
    clearWorkflowMessage,
    disposeActiveOutput,
    setProgress,
    setQueued: setTrimQueued,
  });
  const { cancelOutputProgress, runWorkflow } = useWorkflowRunLifecycle({
    abortActiveOperation,
    activeAbortControllerRef,
    clearCompleted: clearCompletedRunState,
    clearWorkflowMessage,
    createInitialProgress,
    disposeActiveOutput,
    notifyError,
    rememberAbortController,
    setBusy,
    setProgress,
    setQueued: setTrimQueued,
    setWorkflowOutputError: setOutputWorkflowMessage,
  });

  const updateSource = (file: BinarySource | null) => {
    abortActiveOperation();
    // The old run can take a while to stop. Letting go of it keeps it from clearing what the new ROM reports.
    rememberAbortController(null);
    resetWorkflowOutput();
    stagedTrimWorkflowGenerationRef.current += 1;
    setDropNoticeRouting(null);
    setSourceState(null);
    if (props.source === undefined) setInternalSource(file);
    props.onSourceChange?.(file);
  };

  // Single-bucket unified routing: ask which ROM to use when several are dropped;
  // report patches when they have no bucket on Trim. See routeSingleRom.
  const handledPageDropIdRef = useRef<number | null>(null);
  const { busyDropNotice, refuseDrop } = useBusyDropNotice(busy);
  const handleUnifiedDrop = (files: File[]) => {
    // Clearing the ROM or cancelling already stopped the run. So a new ROM need not wait for it.
    if (busy && source && !activeAbortControllerRef.current?.signal.aborted) {
      refuseDrop();
      return;
    }
    const routed = routeSingleRom(files);
    if (routed.roms.length > 1) {
      setDropNoticeRouting(null);
      void selectRomDropCandidate(routed.roms, localizer.message("ui.step.rom"), selectFile).then((selected) => {
        if (!selected) {
          setDropNoticeRouting(routed.ignoredPatches.length ? { ...routed, unused: [] } : null);
          return;
        }
        updateSource(selected);
        setDropNoticeRouting({ ...routed, source: selected, unused: [] });
      });
      return;
    }
    if (routed.source) updateSource(routed.source);
    setDropNoticeRouting(routed);
  };

  // Forward a page-level drop (dragging anywhere on the page) to the unified
  // handler so the whole tab is a drop target, not just the dropzone box.
  usePageDropForwarder(props.pageDrop, (files) => handleUnifiedDrop(files), handledPageDropIdRef);
  const cancelSourceStaging = () => {
    setTrimQueued(false);
    stagedTrimWorkflowGenerationRef.current += 1;
    const workflow = stagedTrimWorkflowRef.current;
    stagedTrimWorkflowRef.current = null;
    stagedTrimWorkflowReadyRef.current = null;
    workflow?.dispose().catch(() => undefined);
    setSourceStaging(false);
    clearProgressForStage("input");
    updateSource(null);
  };

  cancelSelectionRef.current = (request) => {
    if (request.sourceIndex === -1) return;
    updateSource(null);
  };

  const updateSettings = (nextSettings: TrimPatchFormSettings) => {
    resetWorkflowOutput({ clearProgress: false });
    if (!props.settings) setInternalSettings(nextSettings);
    props.onSettingsChange?.(nextSettings);
  };

  const updateMode = (nextMode: TrimMode) => {
    if (nextMode === mode || !source) return;
    resetWorkflowOutput();
    setModeChoice({ mode: nextMode, source });
  };

  const updateOutputFormat = (nextOutputFormat: string) => {
    setOutputFormatEdited(true);
    resetWorkflowOutput();
    if (props.outputFormat === undefined) setInternalOutputFormat(nextOutputFormat);
    props.onOutputFormatChange?.(nextOutputFormat);
  };

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;
    const stage = async () => {
      const generation = ++stagedTrimWorkflowGenerationRef.current;
      emitTrimFormTrace("stage.reset", {
        generation,
        hadStagedWorkflow: !!stagedTrimWorkflowRef.current,
        reason: source ? "source-or-settings-changed" : "empty-source",
        sourceName: sourceFileName,
        stagingSettingsKey,
      });
      stagedTrimWorkflowRef.current?.dispose().catch(() => undefined);
      stagedTrimWorkflowRef.current = null;
      stagedTrimWorkflowReadyRef.current = null;
      if (!source) {
        setSourceState(null);
        setSourceStaging(false);
        return;
      }
      const TrimWorkflowConstructor = trimWorkflowOverride || (await loadBrowserApi()).TrimWorkflow;
      if (disposed) return;
      const workflow = new TrimWorkflowConstructor({
        ...(resolvedAssetBaseUrl ? { assetBaseUrl: resolvedAssetBaseUrl } : {}),
        id: `${workflowIdRef.current}:stage:${generation}`,
        selectFile,
        settings: stagingSettingsRef.current,
      });
      emitTrimFormTrace("stage.workflow.created", {
        generation,
        sourceName: sourceFileName,
        workflowId: workflow.id,
      });
      stagedTrimWorkflowRef.current = workflow;
      const handleProgress = createProgressHandler("input");
      workflow.on("progress", handleProgress);
      // A timed-out identification is upgraded by the controller once the pack loads; mirror it into
      // the card and the identification-derived output name (only once staging published a state).
      const handleChange = () => {
        if (stagedTrimWorkflowGenerationRef.current !== generation || stagedTrimWorkflowRef.current !== workflow)
          return;
        const next = workflow.getInput();
        setSourceState((previous) =>
          previous && next && !sameIdentification(previous.identification, next.identification) ? next : previous,
        );
      };
      workflow.on("change", handleChange);
      setSourceStaging(true);
      emitTrimFormTrace("stage.set-input.start", {
        generation,
        sourceName: sourceFileName,
        workflowId: workflow.id,
      });

      const stagedReady = workflow
        .setInput(source)
        .then(() => {
          if (stagedTrimWorkflowGenerationRef.current !== generation) return;
          emitTrimFormTrace("stage.set-input.finish", {
            generation,
            input: workflow.getInput(),
            workflowId: workflow.id,
          });
          setSourceState(workflow.getInput());
        })
        .catch((error) => {
          if (stagedTrimWorkflowGenerationRef.current !== generation) return;
          const normalizedError = error instanceof Error ? error : new Error(String(error));
          emitTrimFormTrace("stage.set-input.fail", {
            error,
            generation,
            input: workflow.getInput(),
            workflowId: workflow.id,
          });
          const nextSourceState = workflow.getInput();
          setSourceState(nextSourceState);
          if (
            getErrorCode(normalizedError) !== "WORKFLOW_SELECTION_SKIPPED" &&
            !hasSourceQueueWarning(nextSourceState)
          ) {
            setWorkflowMessage("source", normalizedError);
            onErrorRef.current?.(normalizedError);
          }
        })
        .finally(() => {
          workflow.off("progress", handleProgress);
          if (stagedTrimWorkflowGenerationRef.current === generation) {
            emitTrimFormTrace("stage.finish", {
              generation,
              keptStagedWorkflow: stagedTrimWorkflowRef.current === workflow,
              workflowId: workflow.id,
            });
            setSourceStaging(false);
            clearProgressForStage("input");
            // A last checksum event with no completion event (an empty file) would otherwise pin the checks panel.
            clearProgressForStage("checksum");
          } else {
            emitTrimFormTrace("stage.finish.stale", {
              currentGeneration: stagedTrimWorkflowGenerationRef.current,
              generation,
              workflowId: workflow.id,
            });
            void workflow.dispose();
          }
        });
      stagedTrimWorkflowReadyRef.current = stagedReady;

      cleanup = () => {
        workflow.off("progress", handleProgress);
        workflow.off("change", handleChange);
        emitTrimFormTrace("stage.cleanup", {
          generation,
          isCurrentWorkflow: stagedTrimWorkflowRef.current === workflow,
          workflowId: workflow.id,
        });
        if (stagedTrimWorkflowRef.current === workflow) {
          stagedTrimWorkflowGenerationRef.current += 1;
          stagedTrimWorkflowRef.current = null;
          stagedTrimWorkflowReadyRef.current = null;
        }
        workflow.dispose().catch(() => undefined);
      };
    };
    void stage();
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [
    clearProgressForStage,
    createProgressHandler,
    emitTrimFormTrace,
    resolvedAssetBaseUrl,
    selectFile,
    source,
    sourceFileName,
    stagingSettingsKey,
    setWorkflowMessage,
    trimWorkflowOverride,
  ]);

  const markSaveStarted = (saveAs: CompletedTrimOutput["saveAs"]) =>
    setCompletedOutput((current) => (current?.saveAs === saveAs ? { ...current, saveStarted: true } : current));

  const runTrim = async () => {
    if (completedOutput) {
      setTrimQueued(false);
      clearWorkflowMessage();
      await downloadCompletedTrimOutput({
        completedOutput,
        notifyError,
        onSaveStarted: markSaveStarted,
        setOutputWorkflowMessage,
      });
      return;
    }
    const stagedSource = source;
    if (!shouldRunTrim({ setTrimQueued, source: stagedSource, trimPreparationPending, trimQueueBlocked, trimReady }))
      return;
    if (!stagedSource) return;
    await runWorkflow(async (abortController, registerCleanup) => {
      const createRunSettings = () =>
        toCreateWorkflowSettings(
          {
            ...settings,
            output: {
              ...settings.output,
              compression: isCompressionFormat(resolvedOutputFormat) ? resolvedOutputFormat : "none",
            },
          } as CreateSettings,
          executionOutputName,
          props.threads,
        );
      await stagedTrimWorkflowReadyRef.current?.catch(() => undefined);
      const trimWorkflow =
        stagedTrimWorkflowRef.current ||
        new (trimWorkflowOverride || (await loadBrowserApi()).TrimWorkflow)({
          ...(resolvedAssetBaseUrl ? { assetBaseUrl: resolvedAssetBaseUrl } : {}),
          id: workflowIdRef.current,
          selectFile,
          settings: createRunSettings(),
          signal: abortController.signal,
        });
      const usingStagedWorkflow = stagedTrimWorkflowRef.current === trimWorkflow;
      emitTrimFormTrace(usingStagedWorkflow ? "run.reuse-staged" : "run.fallback-created", {
        outputName: executionOutputName,
        sourceName: sourceFileName,
        workflowId: trimWorkflow.id,
      });
      const handleProgress = (event: WorkflowProgress) => {
        if (activeAbortControllerRef.current !== abortController) return;
        const details = getProgressDetails(event);
        if (details.stage === "compress" && markCompressionStart(trimExecutionTimingRef.current)) {
          const { compressionStartedAt, trimStartedAt } = trimExecutionTimingRef.current;
          if (typeof trimStartedAt === "number" && typeof compressionStartedAt === "number") {
            setCompletedTrimTimeMs(Math.max(0, compressionStartedAt - trimStartedAt));
          }
        }
        reportProgressEvent(event, "trim");
      };
      trimWorkflow.on("progress", handleProgress);
      const abortWorkflow = () => trimWorkflow.abort(abortController.signal.reason);
      abortController.signal.addEventListener("abort", abortWorkflow, { once: true });
      registerCleanup(async () => {
        abortController.signal.removeEventListener("abort", abortWorkflow);
        trimWorkflow.off("progress", handleProgress);
        if (!usingStagedWorkflow) await trimWorkflow.dispose();
      });
      await setFallbackTrimInput({
        source: stagedSource,
        sourceFileName,
        trace: emitTrimFormTrace,
        trimWorkflow,
        usingStagedWorkflow,
      });
      await trimWorkflow.setSettings(createRunSettings());
      await trimWorkflow.setOutputFormat(resolvedOutputFormat);
      await trimWorkflow.setMode(mode);
      await trimWorkflow.setOutputName(executionOutputName);

      assertTrimCandidateSelected(trimWorkflow);

      trimExecutionTimingRef.current = { compressionStartedAt: null, trimStartedAt: Date.now() };
      const result = (await trimWorkflow.run()) as BrowserTrimResult;
      if (abortController.signal.aborted) {
        await result.output.dispose();
        throwIfAborted(abortController.signal);
      }
      const completedAt = Date.now();
      const { compressionStartedAt, trimStartedAt } = trimExecutionTimingRef.current;
      const { compressionTimeMs, operationTimeMs: trimTimeMs } = deriveWorkflowRunTiming({
        completedAt,
        compressionStartedAt,
        operationStartedAt: trimStartedAt,
        reportedCompressionTimeMs: result.sizeSummary?.compressionTimeMs,
        reportedOperationTimeMs: result.sizeSummary?.trimTimeMs,
      });
      const completed = toCompletedTrimOutput(result);
      emitTrimFormTrace("run.finish", {
        compressionTimeMs,
        outputName: result.output.fileName,
        outputSize: completed.size,
        reusedStagedWorkflow: usingStagedWorkflow,
        trimTimeMs,
        workflowId: trimWorkflow.id,
      });
      rememberOutputDispose(result.output.dispose);
      // Warm the output's download snapshot so a later download tap reaches navigator.share
      // before its user activation expires (iOS PWA share path).
      void result.output.prepareDownload?.().catch(() => undefined);
      setCompletedOutput(completed);
      setCompletedCompressionTimeMs(compressionTimeMs);
      setCompletedTrimTimeMs(trimTimeMs);
      setProgress(null);
      if (typeof window !== "undefined") {
        await result.output.saveAs();
        markSaveStarted(result.output.saveAs);
      }
      props.onTrimComplete?.(result);
    });
  };

  const onRunClick = () => {
    handleTrimRunClick({
      abortActiveOperation,
      busy,
      setTrimQueued,
      setWarningOpen,
      source,
      startTrim: () => startTrimRun({ runTrim, setTrimQueued, sourceStaging }),
    });
  };

  useEffect(
    () => () => {
      abortActiveOperation();
      stagedTrimWorkflowRef.current?.dispose().catch(() => undefined);
      stagedTrimWorkflowRef.current = null;
      disposeActiveOutput();
    },
    [abortActiveOperation, disposeActiveOutput],
  );

  useQueuedRunEffect({
    blocked: trimQueueBlocked,
    busy,
    canQueue: !!source,
    canStart: trimReady,
    completed: !!completedOutput,
    pending: trimPreparationPending,
    queued: trimQueued,
    run: () => void runTrim(),
    setQueued: setTrimQueued,
  });

  const progressProps = toWorkflowFileProgressProps(progress);
  const waitingProgressProps = toWorkflowFileProgressProps(createWaitingWorkflowProgress());
  const cancelTrimOutputProgress = () => cancelOutputProgress(busy);
  const allFormatOptions = useMemo(
    () =>
      createTrimOutputOptions(rawOutputFormat, {
        rawLabel: source ? undefined : "None",
      }),
    [rawOutputFormat, source],
  );
  const formatOptions = allFormatOptions.filter((option) => isOfferedOutputFormat(option.value));
  const compressFormatOptions = createCompressionTypeOptions(formatOptions, rawOutputFormat);
  const trimTimingText = formatRunTiming(completedTrimTimeMs);
  const compressTimingText = formatRunTiming(completedCompressionTimeMs);
  const { checksumProps, stageBytes, stageLabel, stagePct, staging } = getTrimSourceStaging({
    busy,
    progress,
    progressProps,
    sourceStaging,
    sourceState,
    waitingProgressProps,
  });

  useAgentWorkflow("trim", {
    getState: () =>
      describeTrimState({
        busy,
        completedOutput,
        errorCode,
        message,
        options: { mode, outputFormat: resolvedOutputFormat, outputName: executionOutputName, restoreAvailable },
        progress,
        source,
        sourceState,
        staging: sourceStaging,
        queued: trimQueued,
        warningOpen,
      }),
    actions: createTrimAgentActions({
      actionDisabled,
      busy,
      cancelRun: cancelTrimOutputProgress,
      cancelSourceStaging,
      dismissWarning: () => setWarningOpen(false),
      download: () => void runTrim(),
      hasOutput: !!completedOutput,
      mode,
      queued: trimQueued,
      restoreAvailable,
      run: onRunClick,
      sourceStaging,
      updateMode,
      warningOpen,
    }),
  });
  const sourceNoticeMessage = getSourceNoticeMessage(sourceState);
  const sourceNotice = createTrimSourceNotice({
    clearWorkflowMessage,
    errorCode,
    message,
    messageDismissible,
    runtimeSourceNoticeVisible: sourceFailed,
    sourceNoticeMessage,
    sourceState,
  });
  const sourceItems = buildTrimSourceItems({
    checksumProps,
    onRemove: () => updateSource(null),
    resolvedSourceFileName,
    source,
    sourceState,
    stageBytes,
    stageLabel,
    stagePct,
    staging,
  });
  const trimCompressPanel = buildCompressPanel(
    resolvedOutputFormat,
    settings as Record<string, unknown>,
    createTrimCompressSource(source, sourceState, resolvedSourceFileName),
  );

  // The selvage status strip mirrors this workflow's job state.
  useWorkbenchActivity(workflowIdRef.current, {
    busy,
    completed: !!completedOutput,
    failed: !!message,
    queued: trimQueued,
    tool: "trim",
  });

  const createOutputModel = (): TrimPatchFormViewModel["output"] => ({
    action: (
      <TrimOutputAction
        busy={busy}
        completedOutput={completedOutput}
        disabled={actionDisabled}
        mode={mode}
        onCancelProgress={cancelTrimOutputProgress}
        onDownload={() => void runTrim()}
        onRun={onRunClick}
        progressProps={progressProps}
        progressStage={progress?.stage}
        queued={trimQueued}
        sourceInputSize={sourceState?.size}
        waitingProgressProps={waitingProgressProps}
      />
    ),
    next: (
      <SendFilesButton
        disabled={actionDisabled}
        files={[completedOutput]}
        label={{ full: localizer.message("ui.finished.play") }}
        romName={resolvedSourceFileName}
        view="test"
      />
    ),
    compress: buildOutputCompressionPanel({
      disabled: formDisabled,
      fields: trimCompressPanel?.fields,
      formatId: "trim-builder-select-output-compression",
      formatOptions: compressFormatOptions,
      formatValue: resolvedOutputFormat,
      note: trimCompressPanel?.note,
      onFieldChange: (key, value, updates) => updateSettings({ ...settings, ...(updates || { [key]: value }) }),
      onFormatChange: updateOutputFormat,
      timing: compressTimingText,
    }),
    disabled: formDisabled,
    fileName: resolvedOutputName,
    fileNameId: "trim-builder-output-file",
    fileNamePlaceholder: mode === "restore" ? "Restored filename (no extension)" : "Trimmed filename (no extension)",
    format: resolvedOutputFormat,
    outputExtensions: [
      getTrimOutputExtension(resolvedSourceFileName, resolvedOutputFormat, settings, sourceFileName),
      getSourceExtension(resolvedSourceFileName),
    ],
    formatId: "trim-builder-select-output-format",
    formatOptions,
    headerExtra: restoreAvailable ? (
      <TrimModeToggle disabled={formDisabled} onChange={updateMode} value={mode} />
    ) : undefined,
    info: <TrimOutputInfo restoreAvailable={restoreAvailable} />,
    meta: trimTimingText ? <span className="t">{trimTimingText}</span> : undefined,
    notice: (
      <TrimOutputNotice
        errorCode={errorCode}
        message={messagePlacement === "output" ? message : ""}
        onDismiss={messageDismissible ? clearWorkflowMessage : undefined}
        onRetry={onRunClick}
        runKind={trimRunKind}
        runSummary={trimRunSummary}
      />
    ),
    num: "3",
    nameSource: identifiedOutputTitle
      ? {
          identifiedName: identifiedOutputTitle,
          on: useIdentifiedOutputName,
          // Switching the naming source discards any hand-typed name: the toggle
          // picks which automatic name is used, and a manual name would hide it.
          onChange: (on: boolean) => {
            setOutputName("");
            updateSettings({
              ...settings,
              output: { ...settings.output, identifiedName: on, outputName: undefined },
            });
          },
        }
      : null,
    onFileNameChange: (value) => {
      setOutputName(value);
      updateSettings({
        ...settings,
        output: { ...settings.output, outputName: value.trim() || undefined },
      });
    },
    onFormatChange: updateOutputFormat,
    title: mode === "restore" ? "Restore" : "Trim",
  });

  const isSourceSettled = !!source && !trimPreparationPending;
  const trimRunInput = {
    fileName: resolvedSourceFileName,
    mode,
    restoreAvailable,
    trimSupported: sourceState?.trimSupported,
    xiso: xisoInput,
  };
  const trimRunKind = getTrimRunKind(trimRunInput);
  const trimRunSummary = isSourceSettled ? describeTrimRun(trimRunInput) : "";
  const trimWarning = getTrimWarning({
    fileName: sourceFileName,
    mode,
    preparationPending: trimPreparationPending,
    restoreAvailable,
    xisoInput,
  });

  const createModel = (): TrimPatchFormViewModel => ({
    done: !!completedOutput,
    onSelectTab: props.onSelectTab,
    warning: {
      ...trimWarning,
      dismissLabel: "Got it",
      onDismiss: () => setWarningOpen(false),
      open: warningOpen,
    },
    dialog: candidateSelectionDialog,
    dropZone: {
      accept: getFileInputAcceptAttributes().unifiedRom,
      addLabel: "Replace the ROM",
      afterDropZone: (
        <>
          {busyDropNotice}
          {renderDropNotice(dropNoticeRouting, localizer)}
        </>
      ),
      big: trimSourceEmpty,
      disabled: formDisabled,
      heroLabel: "Drop or click to add a ROM to trim",
      heroLabelCoarse: "Tap to add a ROM to trim",
      id: "trim-builder-row-unified-drop",
      inputId: "trim-builder-input-file-unified",
      onFiles: handleUnifiedDrop,
      supported: TRIM_SUPPORTED_FILES,
    },
    output: createOutputModel(),
    sourceEmpty: trimSourceEmpty,
    sourceStep: {
      id: "trim-builder-row-source",
      info: (
        <InfoPopover title="ROM input">
          <strong>ROM</strong>
          <ul>
            <li>Drop a {TRIM_PLATFORM_SUMMARY} image to remove unused padding.</li>
            <li>GameCube and Wii discs are not supported here; use Compress to convert them to RVZ.</li>
            <li>Archives are extracted; pick the ROM if several candidates are found.</li>
          </ul>
        </InfoPopover>
      ),
      items: sourceItems,
      notice: sourceNotice,
      num: "2",
      title: "ROM",
    },
  });
  const model = createModel();

  return <TrimPatchFormView {...model} />;
}

export { TrimPatchForm };
