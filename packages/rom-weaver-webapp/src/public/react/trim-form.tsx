import { Download, Scissors, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hasDiscImageEvidence, isXboxSource, XBOX_PLATFORM } from "../../lib/compression/disc-image-policy.ts";
import OutputCompressionManager from "../../lib/compression/output-compression-manager.ts";
import {
  CREATE_ROM_SPECIFIC_COMPRESSION_FORMATS,
  getCompressionOutputExtension,
  isCompressionFormat,
  resolveAutomaticCompressionFormat,
} from "../../lib/compression/container-format-registry.ts";
import { isZ3dsCompressedExtension } from "../../lib/compression/z3ds-subtypes.ts";
import { removeKnownOutputExtension, withOutputExtension } from "../../lib/output/output-name-validation.ts";
import { sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import { markTrimOutputStem, type TrimMode } from "../../lib/trim/trim-output-name.ts";
import { throwIfAborted } from "../../lib/errors.ts";
import { emitTraceLog } from "../../lib/logging.ts";
import type {
  BrowserSaveDestination,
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
import { type FileProgressProps, Notice } from "./components/ds/feedback.tsx";
import { InfoPopover } from "./components/ds/layout.tsx";
import { StageStatus, stageBarValue, stagePercent, stageStatusLabel } from "./components/ds/staging-meta.tsx";
import { OutputRunAction } from "./components/ds/workflow-output-step.tsx";
import { buildCompressPanel } from "./compress-options.ts";
import { getFileInputAcceptAttributes } from "./file-input-accept";
import { useInputSelectionHandler } from "./input-selection-handler.ts";
import { createCompressionTypeOptions, createTrimOutputOptions } from "./output-view-model.ts";
import type { BinarySource } from "./patcher-form.ts";
import type { CandidateSelectionPrompt, TrimPatchFormProps, TrimPatchFormSettings } from "./public-types.ts";
import {
  allowsDefaultCompressionSpecial,
  getCreateSettingsOutputName,
  getDefaultCompressionArchive,
  getDefaultCompressionMode,
  toCreateWorkflowSettings,
  useCreateSettings,
  useRomWeaverSettings,
  useRomWeaverAssetBaseUrl,
  useUiLocalizer,
} from "./settings-context.tsx";
import { TrimPatchFormView, type TrimPatchFormViewModel } from "./trim-form-view.tsx";
import { TrimModeToggle } from "./trim-mode-toggle.tsx";
import { describeTrimRun, getTrimRunKind } from "./trim-run-summary.ts";
import { TRIM_PLATFORM_SUMMARY, TRIM_SUPPORTED_FILES } from "./trim-supported-files.ts";
import {
  getRomDropNotice,
  getRomDropNoticeLevel,
  routeSingleRom,
  selectRomDropCandidate,
} from "./unified-drop-routing.ts";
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
import { describeAgentSource, useAgentWorkflow } from "../../webapp/agent/workflow-registry.ts";

const FILE_EXTENSION_REGEX = /\.[^./\\]+$/;

type BrowserTrimWorkflow = InstanceType<typeof TrimWorkflow>;
type CompletedTrimOutput = {
  fileName: string;
  inputSize?: number;
  rawSize?: number;
  /** A save has started, so the file is in the downloads where the browser allows it. */
  saveStarted?: boolean;
  saveAs: (destination?: BrowserSaveDestination) => Promise<void>;
  size?: number;
};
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
    <Notice id={id} level={level} onDismiss={onDismiss} onRetry={onRetry}>
      {message}
    </Notice>
  ) : null;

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

const TrimOutputAction = ({
  busy,
  completedOutput,
  disabled,
  mode,
  onCancelProgress,
  onDownload,
  onRun,
  progressProps,
  progressStage,
  queued,
  sourceInputSize,
  waitingProgressProps,
}: {
  busy: boolean;
  completedOutput: CompletedTrimOutput | null;
  disabled: boolean;
  mode: TrimMode;
  onCancelProgress: () => void;
  onDownload: () => void;
  onRun: () => void;
  progressProps: FileProgressProps | null;
  progressStage?: string;
  queued: boolean;
  sourceInputSize?: number;
  waitingProgressProps: FileProgressProps | null;
}) => (
  <OutputRunAction
    disabled={disabled}
    download={
      completedOutput
        ? getCompletedDownloadMeta(
            completedOutput.fileName,
            completedOutput.size,
            completedOutput.inputSize ?? sourceInputSize,
            completedOutput.rawSize,
            mode,
          )
        : undefined
    }
    finished={
      completedOutput ? { fileName: completedOutput.fileName, saveStarted: completedOutput.saveStarted } : undefined
    }
    icon={
      completedOutput ? (
        <Download aria-hidden="true" />
      ) : busy ? undefined : mode === "restore" ? (
        <Undo2 aria-hidden="true" />
      ) : (
        <Scissors aria-hidden="true" />
      )
    }
    id="trim-builder-button-run"
    onClick={completedOutput ? onDownload : onRun}
    progress={
      queued
        ? waitingProgressProps
          ? {
              ...waitingProgressProps,
              cancelLabel: mode === "restore" ? "Cancel queued restore" : "Cancel queued trim",
              onCancel: onCancelProgress,
            }
          : null
        : busy && progressProps && progressStage !== "input"
          ? {
              ...progressProps,
              cancelLabel: mode === "restore" ? "Cancel restore" : "Cancel trim",
              onCancel: onCancelProgress,
            }
          : null
    }
  >
    {mode === "restore" ? "Restore & download" : "Trim & download"}
  </OutputRunAction>
);

// Raw extension keeps the trimmed bytes uncompressed; zip/7z wrap the trimmed file in an archive.
const getSourceExtension = (fileName: string) => {
  const match = fileName.match(FILE_EXTENSION_REGEX);
  return match ? match[0].slice(1).toLowerCase() : "raw";
};

const getFileNameStem = (fileName: string) => fileName.replace(FILE_EXTENSION_REGEX, "").trim();

const getTrimOutputExtension = (
  sourceFileName: string,
  outputFormat: string,
  settings?: TrimPatchFormSettings,
  uploadedFileName?: string,
) => {
  if (isCompressionFormat(outputFormat))
    return getCompressionOutputExtension(outputFormat, {
      // A trimmed `.z3ds`/`.zcci` upload keeps its own extension rather than the one the
      // extracted image's subtype maps to (a generic `.z3ds` extracts to `.cci`).
      inputFileName:
        outputFormat === "z3ds" && uploadedFileName && isZ3dsCompressedExtension(getSourceExtension(uploadedFileName))
          ? uploadedFileName
          : sourceFileName,
      settings,
    });
  return outputFormat || getSourceExtension(sourceFileName);
};

// The filename field holds the stem only - the format selector owns the
// extension, which resolveTrimExecutionOutputName appends at run time.
const getDefaultTrimOutputName = (sourceFileName: string, mode: TrimMode, identifiedBase?: string | null) =>
  markTrimOutputStem(identifiedBase || getFileNameStem(sourceFileName), getFileNameStem(sourceFileName), mode);

const ensureTrimmedOutputName = (outputName: string, sourceFileName: string, mode: TrimMode) => {
  const normalizedOutputName = outputName.trim();
  if (!normalizedOutputName) return normalizedOutputName;
  // The typed name is a stem, so only a known extension ends it: `Hack v1.2` keeps its `.2`.
  const outputBaseName = removeKnownOutputExtension(normalizedOutputName).trim().toLowerCase();
  const sourceBaseName = getFileNameStem(sourceFileName).toLowerCase();
  if (outputBaseName && outputBaseName === sourceBaseName) {
    return getDefaultTrimOutputName(sourceFileName, mode);
  }
  return normalizedOutputName;
};

const resolveTrimExecutionOutputName = (
  outputName: string,
  outputFormat: string,
  sourceFileName: string,
  settings?: TrimPatchFormSettings,
  uploadedFileName?: string,
) => {
  const normalizedOutputName = sanitizeTypedOutputName(outputName);
  if (!normalizedOutputName) return normalizedOutputName;
  return withOutputExtension(
    normalizedOutputName,
    getTrimOutputExtension(sourceFileName, outputFormat, settings, uploadedFileName),
  );
};

const getFiniteSize = (size?: number | null) => (typeof size === "number" && Number.isFinite(size) ? size : undefined);

const getCompletedDownloadMeta = (
  fileName: string,
  size?: number | null,
  inputSize?: number | null,
  rawSize?: number | null,
  mode: TrimMode = "trim",
) => {
  const outputSize = getFiniteSize(size);
  const sourceSize = getFiniteSize(inputSize);
  const trimmedSize = getFiniteSize(rawSize) ?? outputSize;
  const rawSavedSize =
    typeof sourceSize === "number" && typeof trimmedSize === "number" ? Math.max(0, sourceSize - trimmedSize) : 0;
  const compressedSavedSize =
    typeof outputSize === "number" && typeof trimmedSize === "number" ? Math.max(0, trimmedSize - outputSize) : 0;
  const savedSize = [
    rawSavedSize > 0 ? `${formatByteSize(rawSavedSize)} raw` : "",
    compressedSavedSize > 0 ? `${formatByteSize(compressedSavedSize)} compressed` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const unchanged = typeof sourceSize === "number" && sourceSize === trimmedSize && compressedSavedSize === 0;
  let verb = unchanged ? "Already trimmed" : "Trimmed";
  if (mode === "restore") verb = unchanged ? "Already padded" : "Restored";
  return {
    format: `${verb} .${getSourceExtension(fileName)}`,
    savedSize: savedSize || undefined,
    size: typeof outputSize === "number" ? formatByteSize(outputSize) : undefined,
  };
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

const resolveTrimAutomaticOutputFormat = ({
  automaticCompressionFormat,
  defaultArchiveFormat,
  defaultCompressionMode,
  extractedCompressionFormat,
  rawOutputFormat,
}: {
  automaticCompressionFormat: string;
  defaultArchiveFormat: string;
  defaultCompressionMode: Parameters<typeof allowsDefaultCompressionSpecial>[0];
  /** The format the extracted image alone resolves to, ignoring the archive it came from. */
  extractedCompressionFormat: string;
  rawOutputFormat: string;
}) => {
  // "auto" keeps the input's own container; otherwise a ROM inside a ZIP/7z gets the same
  // ROM-specific default (a `.3ds` -> Z3DS) as the bare ROM would.
  const automaticSpecialOutputFormat =
    getTrimSpecialOutputFormat(automaticCompressionFormat, defaultCompressionMode) ||
    (defaultCompressionMode === "auto"
      ? ""
      : getTrimSpecialOutputFormat(extractedCompressionFormat, defaultCompressionMode));
  const automaticDefaultFormat = getTrimDefaultOutputFormat(
    automaticCompressionFormat,
    automaticSpecialOutputFormat,
    defaultArchiveFormat,
    defaultCompressionMode,
  );
  return automaticSpecialOutputFormat || (automaticDefaultFormat === "none" ? rawOutputFormat : automaticDefaultFormat);
};

const getTrimSpecialOutputFormat = (
  automaticCompressionFormat: string,
  defaultCompressionMode: Parameters<typeof allowsDefaultCompressionSpecial>[0],
) => {
  if (!allowsDefaultCompressionSpecial(defaultCompressionMode)) return "";
  if (!["chd", "z3ds"].includes(automaticCompressionFormat)) return "";
  return automaticCompressionFormat;
};

const getTrimDefaultOutputFormat = (
  automaticCompressionFormat: string,
  automaticSpecialOutputFormat: string,
  defaultArchiveFormat: string,
  defaultCompressionMode: Parameters<typeof allowsDefaultCompressionSpecial>[0],
) => {
  if (defaultCompressionMode === "auto") return automaticCompressionFormat;
  return automaticSpecialOutputFormat || defaultArchiveFormat;
};

type InternalTrimPatchFormProps = TrimPatchFormProps & {
  trimWorkflow?: typeof TrimWorkflow;
};

type PendingTrimDrop = ReturnType<typeof routeSingleRom>;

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
  const dropNotice = dropNoticeRouting ? getRomDropNotice(dropNoticeRouting, localizer) : "";
  const dropNoticeLevel = dropNoticeRouting ? getRomDropNoticeLevel(dropNoticeRouting) : "warn";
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
  const chosenMode = modeChoice && modeChoice.source === source ? modeChoice.mode : null;
  const mode: TrimMode = restoreAvailable ? (chosenMode ?? (sourceState?.paddingTrimmed ? "restore" : "trim")) : "trim";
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
  const uploadDisabled = !!props.disabled || busy;
  const outputDisabled = !!props.disabled || busy;
  const trimSourceReady = !!source && sourceState?.status === "ready";
  const trimPreparationPending = sourceStaging || progress?.stage === "input" || (!!source && !sourceState);
  const trimUnsupported = sourceState?.trimSupported === false;
  // A click queued while the source stages is dropped once the support probe flags the input.
  // Only a failure to load the ROM blocks a run. After a failed run, the next one is the retry.
  const sourceFailed = messagePlacement === "source" && !!message;
  const trimQueueBlocked = sourceFailed || hasSourceQueueWarning(sourceState) || trimUnsupported;
  const trimReady = trimSourceReady && !trimPreparationPending;
  const actionDisabled =
    !!props.disabled || trimQueued || !(busy || completedOutput || source) || (trimUnsupported && !busy);
  const sourceFileName = getReactBinarySourceFileName(source, "ROM");
  const resolvedSourceFileName = sourceState?.fileName || sourceFileName;
  const rawOutputFormat = getSourceExtension(resolvedSourceFileName);
  // XISO is the only supported input the engine trims but cannot restore.
  // The dry-run verdict covers a source whose ingest left no platform tag (an `.iso` staged as a container).
  const xisoInput =
    isXboxSource(sourceState?.romType?.platform, resolvedSourceFileName) ||
    (sourceState?.trimSupported === true && sourceState.restoreSupported === false);
  const sourcePlatform = xisoInput ? XBOX_PLATFORM : sourceState?.romType?.platform;
  const defaultCompressionMode = getDefaultCompressionMode(settings);
  const defaultArchiveFormat = getDefaultCompressionArchive(defaultCompressionMode);
  // CHD, RVZ, and Z3DS only apply to matching inputs, so a cartridge ROM never offers them (as in Compress).
  const formatSource = {
    fileName: resolvedSourceFileName,
    metadata: {
      ...(sourceState?.chdMode ? { mode: sourceState.chdMode } : {}),
      ...(sourceState?.romType?.discFormat ? { format: sourceState.romType.discFormat } : {}),
      ...(sourceState?.romType?.recommendedFormat ? { recommendedFormat: sourceState.romType.recommendedFormat } : {}),
      // CHD is never offered for an Xbox XISO (the engine rejects it).
      ...(sourcePlatform ? { platform: sourcePlatform } : {}),
    },
    ...(typeof sourceState?.size === "number" ? { size: sourceState.size } : {}),
  };
  // An input trim cannot handle (a GameCube/Wii disc) is converted in Compress, so Trim offers no
  // CHD, RVZ, or Z3DS output for it either.
  const isOfferedOutputFormat = (format: string) =>
    !(CREATE_ROM_SPECIFIC_COMPRESSION_FORMATS as readonly string[]).includes(format) ||
    (!trimUnsupported && OutputCompressionManager.supportsOutputCompression(formatSource, format));
  const requestedConfiguredFormat = props.outputFormat ?? (outputFormatEdited ? internalOutputFormat : "");
  const configuredOutputFormat = isOfferedOutputFormat(requestedConfiguredFormat) ? requestedConfiguredFormat : "";
  const extractedFormatInput = {
    fallback: defaultArchiveFormat,
    sourceFileName: resolvedSourceFileName,
    sourcePlatform,
    sourceSize: sourceState?.size,
    hasDiscEvidence: hasDiscImageEvidence(sourceState?.romType?.recommendedFormat, sourceState?.chdMode),
  };
  const automaticCompressionFormat = resolveAutomaticCompressionFormat({
    ...extractedFormatInput,
    parentCompressions: sourceState?.parentCompressions,
  });
  const computedAutomaticOutputFormat = resolveTrimAutomaticOutputFormat({
    automaticCompressionFormat,
    defaultArchiveFormat,
    defaultCompressionMode,
    extractedCompressionFormat: resolveAutomaticCompressionFormat(extractedFormatInput),
    rawOutputFormat,
  });
  const automaticOutputFormat =
    trimUnsupported && !isOfferedOutputFormat(computedAutomaticOutputFormat)
      ? rawOutputFormat
      : computedAutomaticOutputFormat;
  const requestedOutputFormat = configuredOutputFormat || automaticOutputFormat;
  // A format outside the offered list (an XISO whose archive default is CHD) falls back to the default archive.
  // An unsupported input keeps its own extension instead, since nothing is written for it.
  const resolvedOutputFormat =
    trimUnsupported || isOfferedOutputFormat(requestedOutputFormat) ? requestedOutputFormat : defaultArchiveFormat;
  const configuredOutputName = getCreateSettingsOutputName(props.settings || props.defaultSettings || providerSettings);
  // Once a run started the file keeps the name it was produced with; a late identification still
  // refreshes the card but must not rename the field away from the Download label.
  const liveIdentifiedTitle = identifiedOutputBaseName(sourceState?.identification);
  const frozenIdentifiedTitleRef = useRef<string | null>(null);
  if (!(busy || completedOutput)) frozenIdentifiedTitleRef.current = liveIdentifiedTitle;
  const identifiedOutputTitle = busy || completedOutput ? frozenIdentifiedTitleRef.current : liveIdentifiedTitle;
  const useIdentifiedOutputName = settings.output?.identifiedName !== false;
  const generatedOutputName =
    configuredOutputName ||
    (source
      ? getDefaultTrimOutputName(resolvedSourceFileName, mode, useIdentifiedOutputName ? identifiedOutputTitle : null)
      : "");
  const rawResolvedOutputName = outputName.trim() || generatedOutputName;
  const resolvedOutputName = ensureTrimmedOutputName(rawResolvedOutputName, resolvedSourceFileName, mode);
  const executionOutputName =
    resolveTrimExecutionOutputName(
      resolvedOutputName,
      resolvedOutputFormat,
      resolvedSourceFileName,
      settings,
      sourceFileName,
    ) ||
    resolveTrimExecutionOutputName(
      generatedOutputName,
      resolvedOutputFormat,
      resolvedSourceFileName,
      settings,
      sourceFileName,
    );
  const latestStagingSettingsKey = createSettingsDependencyKey({ input: settings.input });
  // Each run sends its own threads and log level, so they never restage the ROM. A change to a setting
  // that does waits until the active run ends, because restaging stops the run.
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
  const handleUnifiedDrop = (files: File[]) => {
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
      const outputCompression = isCompressionFormat(resolvedOutputFormat) ? resolvedOutputFormat : "none";
      await stagedTrimWorkflowReadyRef.current?.catch(() => undefined);
      const trimWorkflow =
        stagedTrimWorkflowRef.current ||
        new (trimWorkflowOverride || (await loadBrowserApi()).TrimWorkflow)({
          ...(resolvedAssetBaseUrl ? { assetBaseUrl: resolvedAssetBaseUrl } : {}),
          id: workflowIdRef.current,
          selectFile,
          settings: toCreateWorkflowSettings(
            { ...settings, output: { ...settings.output, compression: outputCompression } } as CreateSettings,
            executionOutputName,
            props.threads,
          ),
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
      await trimWorkflow.setSettings(
        toCreateWorkflowSettings(
          { ...settings, output: { ...settings.output, compression: outputCompression } } as CreateSettings,
          executionOutputName,
          props.threads,
        ),
      );
      await trimWorkflow.setOutputFormat(resolvedOutputFormat);
      await trimWorkflow.setMode(mode);
      await trimWorkflow.setOutputName(executionOutputName);

      if (trimWorkflow.getInput()?.status !== "ready" || !trimWorkflow.getInput()?.selectedCandidateId) {
        throw new Error("Trim source requires candidate selection");
      }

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
      emitTrimFormTrace("run.finish", {
        compressionTimeMs,
        outputName: result.output.fileName,
        outputSize: result.sizeSummary?.outputSize ?? result.output.size,
        reusedStagedWorkflow: usingStagedWorkflow,
        trimTimeMs,
        workflowId: trimWorkflow.id,
      });
      rememberOutputDispose(result.output.dispose);
      // Warm the output's download snapshot so a later download tap reaches navigator.share
      // before its user activation expires (iOS PWA share path).
      void result.output.prepareDownload?.().catch(() => undefined);
      setCompletedOutput({
        fileName: result.output.fileName,
        inputSize: result.sizeSummary?.inputSize,
        rawSize: result.sizeSummary?.rawSize,
        saveAs: result.output.saveAs,
        size: result.sizeSummary?.outputSize ?? result.output.size,
      });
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
  const showInputProgress =
    sourceStaging || (busy && progressProps && progress?.stage === "input" && progress.role === "input");
  const inputProgress = progressProps || waitingProgressProps;
  const inputProgressProps = showInputProgress
    ? {
        ...inputProgress,
        cancelLabel: "Cancel ROM staging",
        onCancel: cancelSourceStaging,
      }
    : null;

  const allFormatOptions = useMemo(
    () =>
      createTrimOutputOptions(rawOutputFormat, {
        rawLabel: source ? undefined : "None",
      }),
    [rawOutputFormat, source],
  );
  const formatOptions = allFormatOptions.filter((option) => isOfferedOutputFormat(option.value));
  const compressFormatOptions = createCompressionTypeOptions(formatOptions, rawOutputFormat);
  const trimTimingText = formatOptionalElapsedMs(completedTrimTimeMs ?? undefined);
  const compressTimingText = formatOptionalElapsedMs(completedCompressionTimeMs ?? undefined);
  const checksumProgress = progress?.stage === "checksum" ? progress : null;
  // Staging treatment shared with the apply form: the resolved card stays mounted
  // and a slim determinate bar on its top edge + a status on the meta line carry
  // progress, rather than swapping the whole card for a bordered progress panel.
  const checksumProps = toWorkflowChecksumProgressProps(checksumProgress);
  const staging = !!inputProgressProps || !!checksumProgress;

  useAgentWorkflow("trim", {
    getState: () => ({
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
      staging: sourceStaging,
      queued: trimQueued,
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
      options: {
        mode,
        outputFormat: resolvedOutputFormat,
        outputName: executionOutputName,
        restoreAvailable,
      },
      output: completedOutput
        ? {
            fileName: completedOutput.fileName,
            inputSize: completedOutput.inputSize,
            rawSize: completedOutput.rawSize,
            size: completedOutput.size,
          }
        : null,
    }),
    actions: {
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
        enabled: !(completedOutput || actionDisabled),
        execute: onRunClick,
      },
      dismissWarning: {
        description: "Close the trim or restore warning dialog. The run is unaffected.",
        enabled: warningOpen,
        execute: () => setWarningOpen(false),
      },
      download: {
        description: "Download the completed trimmed or restored ROM.",
        enabled: !!completedOutput && !busy,
        execute: () => void runTrim(),
      },
      cancel: {
        description: "Cancel ROM staging, a queued run, or the active run.",
        enabled: sourceStaging || trimQueued || busy,
        execute: sourceStaging ? cancelSourceStaging : cancelTrimOutputProgress,
      },
    },
  });
  const stagingProgress = checksumProgress ? checksumProps : inputProgressProps;
  const stagePct = stagePercent(stagingProgress);
  const stageLabel = stageStatusLabel("Checksumming", !checksumProgress && !!inputProgressProps);
  const stageBytes = sourceState?.size ?? sourceState?.sourceSize;
  const sourceNoticeMessage = getSourceNoticeMessage(sourceState);
  const runtimeSourceNoticeVisible = !!message && messagePlacement === "source";
  const sourceNotice = createTrimSourceNotice({
    clearWorkflowMessage,
    errorCode,
    message,
    messageDismissible,
    runtimeSourceNoticeVisible,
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
    source
      ? ({
          ...(source as unknown as Record<string, unknown>),
          ...(sourceState?.chdMode ? { metadata: { mode: sourceState.chdMode } } : {}),
          fileName: resolvedSourceFileName,
        } as Record<string, unknown>)
      : null,
  );

  const trimSourceEmpty = !(source || trimPreparationPending);
  // The selvage status strip mirrors this workflow's job state.
  useWorkbenchActivity(workflowIdRef.current, { busy, completed: !!completedOutput, queued: trimQueued });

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
    compress: buildOutputCompressionPanel({
      disabled: outputDisabled,
      fields: trimCompressPanel?.fields,
      formatId: "trim-builder-select-output-compression",
      formatOptions: compressFormatOptions,
      formatValue: resolvedOutputFormat,
      note: trimCompressPanel?.note,
      onFieldChange: (key, value, updates) => updateSettings({ ...settings, ...(updates || { [key]: value }) }),
      onFormatChange: updateOutputFormat,
      timing: compressTimingText,
    }),
    disabled: outputDisabled,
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
      <TrimModeToggle disabled={outputDisabled} onChange={updateMode} value={mode} />
    ) : undefined,
    info: (
      <InfoPopover title="Output options">
        <strong>Output</strong>
        <ul>
          <li>Set the filename without an extension - the format selector controls it.</li>
          {restoreAvailable ? (
            <>
              <li>Trim removes trailing padding. Restore padding pads a trimmed ROM back to its full size.</li>
              <li>
                Trim appends a 12-byte revert marker that records the removed padding, so Restore padding can bring back
                the original byte for byte.
              </li>
              <li>
                Restore padding is selected for ROMs that are already trimmed. Only a ROM trimmed with a revert marker
                comes back byte for byte; other padding is rebuilt as 0xFF up to a power-of-two size.
              </li>
            </>
          ) : (
            <>
              <li>
                Trimming removes unused space from the image. An Xbox XISO can't be restored afterwards, so keep the
                original.
              </li>
              <li>Choose the raw extension to keep the trimmed bytes, or zip/7z to compress them.</li>
            </>
          )}
        </ul>
      </InfoPopover>
    ),
    meta: trimTimingText ? <span className="t">{trimTimingText}</span> : undefined,
    notice: (
      <>
        {trimRunSummary ? (
          <Notice id="trim-builder-run-summary" level={trimRunKind === "unsupported" ? "warn" : "info"}>
            {trimRunSummary}
          </Notice>
        ) : null}
        <TrimNotice
          id="trim-builder-row-error-message"
          level={errorCode === "AMBIGUOUS_SELECTION" ? "warn" : "error"}
          message={messagePlacement === "output" ? message : ""}
          onRetry={onRunClick}
          onDismiss={messageDismissible ? clearWorkflowMessage : undefined}
        />
      </>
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

  const trimRunInput = {
    fileName: resolvedSourceFileName,
    mode,
    restoreAvailable,
    trimSupported: sourceState?.trimSupported,
    xiso: xisoInput,
  };
  const trimRunKind = getTrimRunKind(trimRunInput);
  const trimRunSummary = source && !trimPreparationPending ? describeTrimRun(trimRunInput) : "";
  let trimWarningBody = `The trimmed copy of ${sourceFileName} is saved as a new download - your original file is not changed. Keep the original: some patches and tools need the untrimmed ROM, and restored padding may not be byte-identical.`;
  if (restoreAvailable) {
    trimWarningBody = `The trimmed copy of ${sourceFileName} is saved as a new download - your original file is not changed. A 12-byte revert marker at its end records the removed padding so Restore padding can rebuild the original exactly. Keep the original: some patches and tools need the untrimmed ROM.`;
  }
  if (xisoInput && mode === "trim") {
    trimWarningBody = `The trimmed copy of ${sourceFileName} is saved as a new download - your original file is not changed. A trimmed XISO is rebuilt without its unused space and cannot be restored to the original, so keep the original: some patches and tools need it.`;
  }
  if (mode === "restore") {
    trimWarningBody = `A padded copy of ${sourceFileName} is saved as a new download - your original file is not changed. Only a ROM trimmed with a revert marker comes back byte for byte; other padding is rebuilt as 0xFF.`;
  }
  if (trimPreparationPending) {
    trimWarningBody = `A new copy of ${sourceFileName} is saved as a download. Supported padding is removed. Your original file is not changed. Keep the original for patches and tools.`;
  }

  const createModel = (): TrimPatchFormViewModel => ({
    done: !!completedOutput,
    onSelectTab: props.onSelectTab,
    warning: {
      body: trimWarningBody,
      dismissLabel: "Got it",
      onDismiss: () => setWarningOpen(false),
      open: warningOpen,
      title:
        mode === "restore"
          ? "Restoring this ROM's padding"
          : xisoInput
            ? "XISO trims can't be restored"
            : "Trimming this ROM",
    },
    dialog: candidateSelectionDialog,
    dropZone: {
      accept: getFileInputAcceptAttributes().unifiedRom,
      addLabel: "Replace the ROM",
      afterDropZone: dropNotice ? (
        <Notice id="trim-builder-input-notice" level={dropNoticeLevel}>
          {dropNotice}
        </Notice>
      ) : null,
      big: trimSourceEmpty,
      disabled: uploadDisabled,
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
