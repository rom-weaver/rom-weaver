import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useEffect,
  useId,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { createLogger } from "../../lib/logging.ts";
import { formatCodedErrorForDisplay, getErrorCode } from "../../presentation/errors.ts";
import {
  normalizePostApplyDownloadBehavior,
  normalizePostApplyTestBehavior,
  postApplyDownloadBehaviorOption,
  postApplyDownloadBehaviorWithFallback,
  postApplyTestBehaviorOption,
} from "../../lib/apply/post-apply-behavior.ts";
import { createBrowserLocalizer } from "../../presentation/localization/index.ts";
import type { CompressionFormat, PostApplyActionBehavior } from "../../types/settings.ts";
import type { ApplyWorkflowResult, ProgressEvent } from "../../types/workflow-runtime-types.ts";
import {
  getChecksumProgressInfoPatch,
  getProgressDetails,
  getProgressStagedInputInfo,
} from "./apply-session-inputs.ts";
import { logUiError } from "./apply-session-logging.ts";
import type { useLocalPatcherSessionState } from "./apply-session-state.ts";
import type {
  ApplyExecutionTimingTracker,
  LocalApplyPatchFormSessionOptions,
  StagedInputInfo,
} from "./apply-session-types.ts";
import type { ApplyPatchRunOptions } from "./apply-workflow-staging-model.ts";
import { toInputProgress } from "./input-session-helpers.ts";
import type { ApplyPatchFormSettings, BinarySource } from "./patcher-form.ts";
import { getPublicOutputSize, toError, waitForNextUiPaint } from "./patcher-form-session-utils.ts";
import { createOutputSizeSummary } from "./patcher-presentation.ts";
import type { RomInputRowState } from "./patcher-ui-state.ts";
import { prepareBootCheckAudioContext, releaseBootCheckAudioContext } from "./boot-check-audio.ts";
import {
  addEntry,
  getApplyEntry,
  releaseLargeEntries,
  setCurrentGame,
  type EmulatorSessionEntry,
} from "./emulator-session-store.ts";
import { getEmulatorJsCore } from "./components/emulatorjs.ts";
import { loadEmulatorRom, releaseLoadedEmulatorRom, renameRomToOutput } from "./components/emulator-load-rom.ts";
import { loadedRomStorageFields } from "./components/loaded-rom-entry.ts";
import { startOpenRequest, watchOpenRequests } from "./emulator-open-request.ts";
import { useRomWeaverSettings } from "./settings-context.tsx";
import { useLatestRef } from "./use-latest-ref.ts";
import { createIndeterminateWorkflowProgress } from "./workflow-run-hooks.ts";
import { deriveWorkflowRunTiming } from "./workflow-run-lifecycle.ts";

type SessionState = ReturnType<typeof useLocalPatcherSessionState>;

type ApplyRunWorkflow = Pick<
  LocalApplyPatchFormSessionOptions,
  "applyPatches" | "downloadOutput" | "onApplyComplete" | "onError" | "onProgress"
>;

type RomInputPatch = Omit<Partial<RomInputRowState>, "info"> & { info?: Partial<RomInputRowState["info"]> };

interface ApplyCompletion {
  applyTimeMs: number | null;
  compressionTimeMs: number | null;
  sizeSummary: ReturnType<typeof createOutputSizeSummary>;
}

// Pure reduction of a finished apply workflow result + the run's timing tracker into the apply/compress
// durations and the output size summary the UI renders. Extracted from the imperative run so the timing
// fallback math (reported value vs. measured-from-tracker) is unit-testable in isolation.
const deriveApplyCompletion = (
  result: ApplyWorkflowResult,
  timing: ApplyExecutionTimingTracker,
  completedAt: number,
): ApplyCompletion => {
  const { applyStartedAt, compressionStartedAt } = timing;
  const { compressionTimeMs, operationTimeMs: applyTimeMs } = deriveWorkflowRunTiming({
    completedAt,
    compressionStartedAt,
    operationStartedAt: applyStartedAt,
    reportedCompressionTimeMs: result.sizeSummary?.compressionTimeMs,
    reportedOperationTimeMs: result.sizeSummary?.applyTimeMs,
  });
  const sizeSummary = createOutputSizeSummary({
    inputBytes: result.sizeSummary?.inputSize ?? result.rom.size,
    inputCompressedBytes: result.sizeSummary?.inputCompressedSize,
    inputDecompressionTimeMs: result.sizeSummary?.inputDecompressionTimeMs,
    outputBytes: result.sizeSummary?.outputSize ?? getPublicOutputSize(result.output),
    patchBytes: result.sizeSummary?.patchSize,
    patchCompressedBytes: result.sizeSummary?.patchCompressedSize,
    rawBytes: result.sizeSummary?.rawSize ?? getPublicOutputSize(result.output),
    showRatio:
      (result.sizeSummary?.rawSize ?? getPublicOutputSize(result.output)) !==
      (result.sizeSummary?.outputSize ?? getPublicOutputSize(result.output)),
  });
  return { applyTimeMs, compressionTimeMs, sizeSummary };
};

// What to apply and whether a run/download is currently permitted - a snapshot of the session.
interface ApplyRunRequest {
  activePatches: BinarySource[];
  /** Index-aligned per-patch run options (header/PPF-undo/checks) replayed by the run. */
  activePatchOptions?: ApplyPatchRunOptions[];
  activeSettings: ApplyPatchFormSettings;
  applyQueueBlocked: boolean;
  /** An earlier click waits to run. The session starts that run itself once it can. */
  applyQueued: boolean;
  busy: boolean;
  canQueueApply: boolean;
  canStartApply: boolean;
  checksumOverrideChecked: boolean;
  containerInputsEnabled?: boolean;
  defaultPatchBasis: "auto" | "base" | "previous";
  effectiveInputs: BinarySource[];
  effectiveResolvedOutputName: string;
  hasPendingDownload: boolean;
  hasStrictInputChecksumMismatch: boolean;
  pendingDownloadFileName: string | null;
  requestedCompression: "auto" | CompressionFormat;
  requestedOutputName: string | undefined;
  resolvedThreads: number | string | undefined;
}

// Side-effecting collaborators the orchestration drives back in the parent session.
interface ApplyRunLifecycle {
  cancelActiveOperation: () => void;
  clearActiveApplyProgress: () => void;
  clearDismissibleErrors: () => void;
  disposeActiveOutput: () => void;
  getPatchKey: (source: BinarySource, sources?: BinarySource[]) => string;
  getStableInputInfo: (info: StagedInputInfo, sources: BinarySource[]) => StagedInputInfo;
  invalidateCompletedOutputState: () => void;
  mergeRomInput: (info: StagedInputInfo, patch?: RomInputPatch) => void;
  rememberAbortController: (controller: AbortController | null) => void;
  rememberActiveOutputCleanup: (cleanup: (() => Promise<void> | void) | null | undefined) => void;
  resetCompletedOutputState: () => void;
  setApplyQueued: Dispatch<SetStateAction<boolean>>;
  /** Spends the override: it covers one run, and the next run needs a new choice. */
  markChecksumOverrideUsed: () => void;
  setPendingDownloadReadyFileName: (fileName: string) => void;
  selectTestView?: () => void;
}

// Long-lived run/output refs owned by the parent session.
interface ApplyRunRefs {
  activeAbortControllerRef: MutableRefObject<AbortController | null>;
  applyExecutionTimingRef: MutableRefObject<ApplyExecutionTimingTracker>;
  patchChangePendingRef: MutableRefObject<boolean>;
  pendingDownloadFileNameRef: MutableRefObject<string | null>;
  pendingDownloadResultRef: MutableRefObject<ApplyWorkflowResult | null>;
}

interface ApplyDownloadOrchestrationContext {
  lifecycle: ApplyRunLifecycle;
  refs: ApplyRunRefs;
  request: ApplyRunRequest;
  session: SessionState;
  workflow: ApplyRunWorkflow;
}

const createApplyProgressHandler = ({
  abortController,
  activePatches,
  applyExecutionTimingRef,
  effectiveInputs,
  getPatchKey,
  getStableInputInfo,
  mergeRomInput,
  onProgress,
  setCompletedApplyTimeMs,
  setPatchProgress,
  setPatchProgressByKey,
  setProgress,
}: {
  abortController: AbortController;
  activePatches: BinarySource[];
  applyExecutionTimingRef: MutableRefObject<ApplyExecutionTimingTracker>;
  effectiveInputs: BinarySource[];
  getPatchKey: ApplyRunLifecycle["getPatchKey"];
  getStableInputInfo: ApplyRunLifecycle["getStableInputInfo"];
  mergeRomInput: ApplyRunLifecycle["mergeRomInput"];
  onProgress?: ApplyRunWorkflow["onProgress"];
  setCompletedApplyTimeMs: SessionState["setCompletedApplyTimeMs"];
  setPatchProgress: SessionState["setPatchProgress"];
  setPatchProgressByKey: SessionState["setPatchProgressByKey"];
  setProgress: SessionState["setProgress"];
}) => {
  let clearedPatchRowProgress = false;
  const recordCompressionStart = () => {
    const timing = applyExecutionTimingRef.current;
    if (timing.compressionStartedAt !== null) return;
    const now = Date.now();
    timing.compressionStartedAt = now;
    if (typeof timing.applyStartedAt === "number") {
      setCompletedApplyTimeMs(Math.max(0, now - timing.applyStartedAt));
    }
  };
  const routeInputProgress = (event: ProgressEvent, details: ReturnType<typeof getProgressDetails>) => {
    const info = getStableInputInfo(getProgressStagedInputInfo(event), effectiveInputs);
    if (!info.id) return;
    mergeRomInput(info, {
      ...getChecksumProgressInfoPatch(details),
      progress: toInputProgress(event),
    });
  };
  const routePatchProgress = (event: ProgressEvent, details: ReturnType<typeof getProgressDetails>) => {
    const order = typeof details.order === "number" ? details.order : -1;
    const patch = (order >= 0 ? activePatches[order] : undefined) || activePatches[0] || null;
    if (!patch) {
      setPatchProgress(toInputProgress(event));
      return;
    }
    const key = getPatchKey(patch);
    setPatchProgressByKey((current) => ({ ...current, [key]: toInputProgress(event) }));
    setPatchProgress(null);
  };
  const routeRunProgress = (event: ProgressEvent) => {
    if (!clearedPatchRowProgress) {
      setPatchProgressByKey({});
      clearedPatchRowProgress = true;
    }
    setPatchProgress(null);
    setProgress(toInputProgress(event));
  };
  return (event: ProgressEvent) => {
    if (abortController.signal.aborted) return;
    const details = getProgressDetails(event);
    if (details.stage === "compress") recordCompressionStart();
    if (details.role === "input" && details.stage !== "apply") routeInputProgress(event, details);
    else if (details.role === "patch" && details.stage !== "apply") routePatchProgress(event, details);
    else routeRunProgress(event);
    onProgress?.(event);
  };
};

const downloadPendingOutput = async ({
  activeSettings,
  downloadOutput,
  fileName,
  onError,
  output,
  setOutputErrorMessage,
}: {
  activeSettings: ApplyPatchFormSettings;
  downloadOutput: NonNullable<ApplyRunWorkflow["downloadOutput"]>;
  fileName: string;
  onError?: ApplyRunWorkflow["onError"];
  output: ApplyWorkflowResult;
  setOutputErrorMessage: SessionState["setOutputErrorMessage"];
}) => {
  try {
    await Promise.resolve(downloadOutput(output, fileName, { interactive: true }));
  } catch (downloadError) {
    const normalizedDownloadError = toError(downloadError);
    logUiError("Output download failed", normalizedDownloadError);
    setOutputErrorMessage(
      formatCodedErrorForDisplay(
        normalizedDownloadError,
        createBrowserLocalizer((activeSettings as { language?: string }).language),
      ),
    );
    onError?.(normalizedDownloadError);
  }
};

/**
 * Session-local override for a setting the Apply step's output options repeat:
 * the public form has no write path back into the host app's persisted
 * settings (`settings-context` is read-only), so a choice made there overrides
 * the setting for this session only, without touching the stored value. Null
 * means "follow the setting". Module-level (not React state) so the setter is
 * reachable from any renderer of the Apply view without threading a prop
 * through the session hooks that don't otherwise need it.
 *
 * `syncSetting` clears the override when the stored value changes: without it,
 * saving in Settings would stay dead for the rest of the session once the
 * output control had been touched.
 */
const createSettingSessionOverride = <T>(normalize: (value: unknown) => T) => {
  let override: T | null = null;
  let settingSnapshot: T | null = null;
  const listeners = new Set<() => void>();
  const get = (): T | null => override;
  const set = (value: T | null): void => {
    if (override === value) return;
    override = value;
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const syncSetting = (settingValue: unknown): void => {
    const normalized = normalize(settingValue);
    if (settingSnapshot === normalized) return;
    const isFirstObservation = settingSnapshot === null;
    settingSnapshot = normalized;
    if (!isFirstObservation) set(null);
  };
  return { get, set, subscribe, syncSetting };
};

const postApplyDownloadBehaviorStore = createSettingSessionOverride(normalizePostApplyDownloadBehavior);
const getPostApplyDownloadBehaviorOverride = postApplyDownloadBehaviorStore.get;
const setPostApplyDownloadBehaviorOverride = postApplyDownloadBehaviorStore.set;
const subscribePostApplyDownloadBehaviorOverride = postApplyDownloadBehaviorStore.subscribe;
const syncPostApplyDownloadBehaviorSetting = postApplyDownloadBehaviorStore.syncSetting;

const postApplyTestBehaviorStore = createSettingSessionOverride(normalizePostApplyTestBehavior);
const getPostApplyTestBehaviorOverride = postApplyTestBehaviorStore.get;
const setPostApplyTestBehaviorOverride = postApplyTestBehaviorStore.set;
const subscribePostApplyTestBehaviorOverride = postApplyTestBehaviorStore.subscribe;
const syncPostApplyTestBehaviorSetting = postApplyTestBehaviorStore.syncSetting;

const verifyBootAfterApplyStore = createSettingSessionOverride((value: unknown): boolean => value === true);
const setVerifyBootAfterApplyOverride = verifyBootAfterApplyStore.set;

const resetApplySessionOverrides = (): void => {
  postApplyDownloadBehaviorStore.set(null);
  postApplyTestBehaviorStore.set(null);
  verifyBootAfterApplyStore.set(null);
};

/** The Verify boot checkbox's controlled value: the override once set, else the live setting. */
const useVerifyBootAfterApplyValue = (settingValue: unknown): boolean => {
  const override = useSyncExternalStore(
    verifyBootAfterApplyStore.subscribe,
    verifyBootAfterApplyStore.get,
    verifyBootAfterApplyStore.get,
  );
  useEffect(() => {
    verifyBootAfterApplyStore.syncSetting(settingValue);
  }, [settingValue]);
  return override ?? settingValue === true;
};

/** The Post Apply Download select's controlled value: the override once set, else the live setting. */
const usePostApplyDownloadBehaviorValue = (settingValue: unknown): PostApplyActionBehavior => {
  const override = useSyncExternalStore(
    subscribePostApplyDownloadBehaviorOverride,
    getPostApplyDownloadBehaviorOverride,
    getPostApplyDownloadBehaviorOverride,
  );
  useEffect(() => {
    syncPostApplyDownloadBehaviorSetting(settingValue);
  }, [settingValue]);
  return normalizePostApplyDownloadBehavior(override ?? settingValue);
};

/** The Post Apply Test select's controlled value: the override once set, else the live setting. */
const usePostApplyTestBehaviorValue = (settingValue: unknown): PostApplyActionBehavior => {
  const override = useSyncExternalStore(
    subscribePostApplyTestBehaviorOverride,
    getPostApplyTestBehaviorOverride,
    getPostApplyTestBehaviorOverride,
  );
  useEffect(() => {
    syncPostApplyTestBehaviorSetting(settingValue);
  }, [settingValue]);
  return normalizePostApplyTestBehavior(override ?? settingValue);
};

type PostApplyActionsOptions = {
  addSessionEntry: (entry: EmulatorSessionEntry) => void;
  core?: string;
  download: () => void | Promise<void>;
  downloadBehavior: PostApplyActionBehavior;
  fileName: string;
  focusDownload: () => void;
  /** False once the output was discarded, such as by a patch change while its download waits for the user. */
  isCurrent?: () => boolean;
  /** False once the visitor asked for another game after the Apply click. That game stays. */
  isNewestGame?: () => boolean;
  loadRom?: typeof loadEmulatorRom;
  onAutomaticActionFailed?: (action: "download" | "test") => void;
  onSelectTestView?: () => void;
  output: ApplyWorkflowResult;
  platform?: string;
  releaseLargeGames?: () => void;
  retainedEntry?: EmulatorSessionEntry | null;
  setCurrentGame: (id: string) => void;
  /** SHA-1 of the ROM that the patches were applied to. */
  sourceSha1?: string;
  testBehavior: PostApplyActionBehavior;
};

type EmulatorPlayableOutput = ApplyWorkflowResult["output"] & {
  getBlob?: () => Promise<Blob>;
  id?: string;
};

type PostApplyActionsResult = {
  downloaded: boolean;
  tested: boolean;
};

const claimPostApplyRun = (
  handledResultRef: MutableRefObject<ApplyWorkflowResult | null>,
  result: ApplyWorkflowResult,
): boolean => {
  if (handledResultRef.current === result) return false;
  handledResultRef.current = result;
  return true;
};

/** Resolves to whether the download started. */
const runAutomaticDownload = async ({
  download,
  focusDownload,
  isCurrent,
  onAutomaticActionFailed,
}: Pick<PostApplyActionsOptions, "download" | "focusDownload" | "onAutomaticActionFailed"> & {
  isCurrent: () => boolean;
}): Promise<boolean> => {
  try {
    await Promise.resolve(download());
    return true;
  } catch {
    if (!isCurrent()) return false;
    onAutomaticActionFailed?.("download");
    // Browsers can reject a download started after the Run gesture expired. The pending
    // button remains available, and focusing it gives the user a direct recovery path.
    focusDownload();
    return false;
  }
};

/** Loads the output for Test. Resolves to `undefined` when it has no file, was discarded, or lost to a newer game. */
const loadAutomaticTestRom = async ({
  isCurrent,
  isNewest,
  loadRom,
  onAutomaticActionFailed,
  outputFileName,
  playableOutput,
  releaseLargeGames,
}: {
  isCurrent: () => boolean;
  isNewest: () => boolean;
  loadRom: typeof loadEmulatorRom;
  onAutomaticActionFailed: PostApplyActionsOptions["onAutomaticActionFailed"];
  outputFileName: string;
  playableOutput: EmulatorPlayableOutput;
  releaseLargeGames: () => void;
}) => {
  releaseLargeGames();
  const blob = await playableOutput.getBlob?.();
  if (!isCurrent()) return undefined;
  if (!blob) {
    onAutomaticActionFailed?.("test");
    return undefined;
  }
  const loaded = await loadRom(blob, outputFileName);
  if (!(isCurrent() && isNewest())) {
    releaseLoadedEmulatorRom(loaded);
    return undefined;
  }
  return loaded;
};

const runPostApplyActions = async ({
  addSessionEntry,
  core,
  download,
  downloadBehavior,
  fileName,
  focusDownload,
  isCurrent = () => true,
  isNewestGame = () => true,
  loadRom = loadEmulatorRom,
  onAutomaticActionFailed,
  onSelectTestView,
  output,
  platform,
  releaseLargeGames = releaseLargeEntries,
  retainedEntry,
  setCurrentGame: selectCurrentGame,
  sourceSha1,
  testBehavior,
}: PostApplyActionsOptions): Promise<PostApplyActionsResult> => {
  const shouldDownload = postApplyDownloadBehaviorOption(downloadBehavior).automatic;
  const shouldTest = postApplyTestBehaviorOption(testBehavior).automatic;
  const downloaded =
    shouldDownload && (await runAutomaticDownload({ download, focusDownload, isCurrent, onAutomaticActionFailed }));

  if (!(shouldTest && isCurrent() && isNewestGame())) return { downloaded, tested: false };
  if (!core) return { downloaded, tested: false };

  let entry = retainedEntry || null;
  const isNewest = startOpenRequest();
  if (!entry) {
    try {
      const playableOutput = output.output as EmulatorPlayableOutput;
      const outputFileName = playableOutput.fileName || fileName;
      const loaded = await loadAutomaticTestRom({
        isCurrent,
        isNewest,
        loadRom,
        onAutomaticActionFailed,
        outputFileName,
        playableOutput,
        releaseLargeGames,
      });
      if (!loaded) return { downloaded, tested: false };
      entry = {
        blob: loaded.blob,
        checksum: loaded.checksum,
        saveIds: loaded.saveIds,
        gameCode: loaded.gameCode,
        sourceSha1,
        core,
        fileName: renameRomToOutput(outputFileName, loaded.fileName),
        id: playableOutput.id || `apply-${fileName}`,
        platform,
        ...loadedRomStorageFields(loaded),
        source: "apply",
      };
      addSessionEntry(entry);
    } catch {
      if (isCurrent()) onAutomaticActionFailed?.("test");
      return { downloaded, tested: false };
    }
  }

  selectCurrentGame(entry.id);
  onSelectTestView?.();
  return { downloaded, tested: true };
};

/**
 * Whether the boot check can have a core for this ROM, judged at the Apply
 * click. The ROM's name and identified platform decide the core the same way
 * after Apply. A ROM that is still loading shows a placeholder name, such as
 * its archive's, so its core is unknown and the click prepares for a check
 * anyway: a queued Apply starts later, without the click WebKit needs.
 */
const mayHaveEmulatorCore = (romInput: RomInputRowState | undefined): boolean => {
  if (!romInput || romInput.loading) return true;
  const fileName = romInput.info.fileName || romInput.info.archiveName;
  const platform = romInput?.info.romType?.platform;
  if (!(fileName || platform)) return true;
  return !!getEmulatorJsCore(platform, fileName);
};

const focusPendingDownload = () => {
  const focus = () => {
    if (typeof document === "undefined") return;
    const button = document.getElementById("rom-weaver-button-apply");
    if (button instanceof HTMLElement) button.focus();
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(focus);
  else queueMicrotask(focus);
};

const handleApplyPrimaryGate = async ({
  activeSettings,
  applyQueueBlocked,
  busy,
  canQueueApply,
  canStartApply,
  cancelActiveOperation,
  clearActiveApplyProgress,
  downloadOutput,
  effectiveResolvedOutputName,
  hasPendingDownload,
  lifecycle,
  onError,
  pendingDownloadFileName,
  pendingDownloadFileNameRef,
  pendingDownloadResult,
  setOutputErrorMessage,
}: {
  activeSettings: ApplyPatchFormSettings;
  applyQueueBlocked: boolean;
  busy: boolean;
  canQueueApply: boolean;
  canStartApply: boolean;
  cancelActiveOperation: () => void;
  clearActiveApplyProgress: () => void;
  downloadOutput: ApplyRunWorkflow["downloadOutput"];
  effectiveResolvedOutputName: string;
  hasPendingDownload: boolean;
  lifecycle: ApplyRunLifecycle;
  onError?: (error: Error) => void;
  pendingDownloadFileName: string | null;
  pendingDownloadFileNameRef: MutableRefObject<string | null>;
  pendingDownloadResult: ApplyWorkflowResult | null;
  setOutputErrorMessage: SessionState["setOutputErrorMessage"];
}) => {
  if (busy) {
    traceApplyPrimaryAction("cancelled active apply");
    lifecycle.setApplyQueued(false);
    cancelActiveOperation();
    clearActiveApplyProgress();
    return true;
  }
  if (pendingDownloadResult && hasPendingDownload) {
    traceApplyPrimaryAction("downloading pending output");
    await downloadPendingOutput({
      activeSettings,
      downloadOutput,
      fileName:
        pendingDownloadFileNameRef.current || pendingDownloadFileName || effectiveResolvedOutputName || "output",
      onError,
      output: pendingDownloadResult,
      setOutputErrorMessage,
    });
    return true;
  }
  if (applyQueueBlocked) {
    traceApplyPrimaryAction("ignored: apply queue blocked");
    lifecycle.setApplyQueued(false);
    return true;
  }
  if (canQueueApply && !canStartApply) {
    traceApplyPrimaryAction("queued: apply not ready");
    lifecycle.setApplyQueued(true);
    return true;
  }
  if (!canStartApply) traceApplyPrimaryAction("ignored: no inputs");
  return !canStartApply;
};

// Every primary-action branch that does not start a run leaves a trace, so a click that changes
// nothing visible can be explained from the log (E2E dumps it when a download never starts).
const applySessionLogger = createLogger("ui:apply-session");
const traceApplyPrimaryAction = (outcome: string, details?: Record<string, unknown>) =>
  applySessionLogger.trace(`apply primary action ${outcome}`, details);

type ApplyBootCheckPreparation = {
  enabledRef: MutableRefObject<boolean>;
  owner: string;
};

const prepareApplyResources = (
  { request, session }: ApplyDownloadOrchestrationContext,
  pendingDownloadResult: ApplyWorkflowResult | null,
  { enabledRef, owner }: ApplyBootCheckPreparation,
) => {
  const { busy, hasPendingDownload, applyQueueBlocked, canQueueApply, canStartApply } = request;
  // An Apply request may queue behind input preparation, which already works on the new disc.
  const requestsApply =
    !(busy || (pendingDownloadResult && hasPendingDownload) || applyQueueBlocked) && (canQueueApply || canStartApply);
  if (requestsApply) releaseLargeEntries({ announce: true });
  // This MUST stay before the first await: WebKit resumes only an
  // AudioContext created while the Apply click is still a user action.
  if (
    enabledRef.current &&
    !busy &&
    !(pendingDownloadResult && hasPendingDownload) &&
    !applyQueueBlocked &&
    (canStartApply || canQueueApply) &&
    mayHaveEmulatorCore(session.localState.romInputs[0])
  ) {
    prepareBootCheckAudioContext(owner);
  }
};

const recordApplyCompletion = (
  { lifecycle, refs, request, session }: ApplyDownloadOrchestrationContext,
  result: ApplyWorkflowResult,
): string => {
  const {
    setCompletedApplyTimeMs,
    setCompletedCompressionTimeMs,
    setCompletedSizeSummary,
    setCompletedWarnings,
    setProgress,
  } = session;
  const { rememberActiveOutputCleanup, setPendingDownloadReadyFileName } = lifecycle;
  const { applyExecutionTimingRef, pendingDownloadResultRef } = refs;
  const { effectiveResolvedOutputName } = request;
  const completedAt = Date.now();
  const { applyTimeMs, compressionTimeMs, sizeSummary } = deriveApplyCompletion(
    result,
    applyExecutionTimingRef.current,
    completedAt,
  );
  setCompletedApplyTimeMs(applyTimeMs);
  setCompletedCompressionTimeMs(compressionTimeMs);
  setProgress({
    indeterminate: false,
    label: `Created ${result.output.fileName}`,
    message: `Created ${result.output.fileName}`,
    percent: 100,
  });
  setCompletedSizeSummary(sizeSummary);
  setCompletedWarnings(result.warnings ?? []);
  rememberActiveOutputCleanup(
    result.outputs.length > 0
      ? async () => {
          await Promise.all(result.outputs.map((output) => Promise.resolve(output.cleanup?.())));
        }
      : result.output.cleanup || null,
  );
  pendingDownloadResultRef.current = result;
  // Warm the output's download snapshot now so a later "Download output" tap reaches
  // navigator.share before its user activation expires (iOS PWA share path).
  void result.output.prepareDownload?.().catch(() => undefined);
  const initialDownloadFileName = result.output.fileName || effectiveResolvedOutputName || "output";
  setPendingDownloadReadyFileName(initialDownloadFileName);
  return initialDownloadFileName;
};

const describePostApplyEmulator = (
  session: SessionState,
  result: ApplyWorkflowResult,
  initialDownloadFileName: string,
) => {
  const romInput = session.localState.romInputs[0];
  const fileName =
    romInput?.info.fileName || romInput?.info.archiveName || initialDownloadFileName || result.output.fileName;
  const platform = romInput?.info.romType?.platform;
  const core = getEmulatorJsCore(platform, fileName);
  const retainedEntry = core ? getApplyEntry(fileName) || getApplyEntry() : null;
  return { core, fileName, platform, retainedEntry, sourceSha1: romInput?.info.sha1 };
};

const watchNewestGameFromClick = (request: ApplyRunRequest, isNewestGameRef: MutableRefObject<() => boolean>): void => {
  // A queued run counts from its click, not from when it starts.
  if (!request.applyQueued) isNewestGameRef.current = watchOpenRequests();
};

/** Resolves to whether this click may start a run. Any other outcome of the click is handled here. */
const passApplyPrimaryGates = async (
  { lifecycle, refs, request, session, workflow }: ApplyDownloadOrchestrationContext,
  pendingDownloadResult: ApplyWorkflowResult | null,
): Promise<boolean> => {
  if (refs.patchChangePendingRef.current && !request.busy) {
    traceApplyPrimaryAction("queued: patch change pending");
    lifecycle.setApplyQueued(true);
    return false;
  }
  return !(await handleApplyPrimaryGate({
    activeSettings: request.activeSettings,
    applyQueueBlocked: request.applyQueueBlocked,
    busy: request.busy,
    canQueueApply: request.canQueueApply,
    canStartApply: request.canStartApply,
    cancelActiveOperation: lifecycle.cancelActiveOperation,
    clearActiveApplyProgress: lifecycle.clearActiveApplyProgress,
    downloadOutput: workflow.downloadOutput,
    effectiveResolvedOutputName: request.effectiveResolvedOutputName,
    hasPendingDownload: request.hasPendingDownload,
    lifecycle,
    onError: workflow.onError,
    pendingDownloadFileName: request.pendingDownloadFileName,
    pendingDownloadFileNameRef: refs.pendingDownloadFileNameRef,
    pendingDownloadResult,
    setOutputErrorMessage: session.setOutputErrorMessage,
  }));
};

// React state does not turn the button busy synchronously. Use the run's existing controller
// as the immediate lock so a queued effect or rapid second click cannot start another apply.
const isApplyRunActive = ({ activeAbortControllerRef }: ApplyRunRefs): boolean => {
  if (!activeAbortControllerRef.current) return false;
  traceApplyPrimaryAction("ignored: abort controller still active", {
    aborted: activeAbortControllerRef.current.signal.aborted,
  });
  return true;
};

/** Locks the session for a new run, clears what the last one left, and picks the run's validation settings. */
const beginApplyRun = ({ lifecycle, refs, request, session }: ApplyDownloadOrchestrationContext) => {
  const { activeSettings, checksumOverrideChecked, hasStrictInputChecksumMismatch } = request;
  const useChecksumOverride = hasStrictInputChecksumMismatch && checksumOverrideChecked;
  if (useChecksumOverride) lifecycle.markChecksumOverrideUsed();
  const validation = useChecksumOverride
    ? {
        ...activeSettings.validation,
        requireInputChecksumMatch: false,
      }
    : activeSettings.validation;
  const abortController = new AbortController();
  lifecycle.rememberAbortController(abortController);
  session.setBusy(true);
  lifecycle.clearDismissibleErrors();
  lifecycle.invalidateCompletedOutputState();
  refs.applyExecutionTimingRef.current = {
    applyStartedAt: Date.now(),
    compressionStartedAt: null,
  };
  session.setProgress(createIndeterminateWorkflowProgress({ label: "Applying patch...", stage: "apply" }));
  return { abortController, validation };
};

/** Frees the session for the next run. */
const endApplyRun = (
  { lifecycle, refs, session }: ApplyDownloadOrchestrationContext,
  abortController: AbortController,
): void => {
  if (refs.activeAbortControllerRef.current === abortController) lifecycle.rememberAbortController(null);
  refs.applyExecutionTimingRef.current = {
    applyStartedAt: null,
    compressionStartedAt: null,
  };
  lifecycle.clearActiveApplyProgress();
  session.setBusy(false);
};

const createApplyRunInput = (
  { lifecycle, refs, request, session, workflow }: ApplyDownloadOrchestrationContext,
  abortController: AbortController,
  validation: ApplyPatchFormSettings["validation"],
): Parameters<ApplyRunWorkflow["applyPatches"]>[0] => {
  const { activePatches, activePatchOptions, activeSettings, defaultPatchBasis, effectiveInputs } = request;
  return {
    inputs: effectiveInputs,
    options: {
      ...activeSettings,
      input: {
        ...activeSettings.input,
        containerInputsEnabled: request.containerInputsEnabled,
      },
      onProgress: createApplyProgressHandler({
        abortController,
        activePatches,
        applyExecutionTimingRef: refs.applyExecutionTimingRef,
        effectiveInputs,
        getPatchKey: lifecycle.getPatchKey,
        getStableInputInfo: lifecycle.getStableInputInfo,
        mergeRomInput: lifecycle.mergeRomInput,
        onProgress: workflow.onProgress,
        setCompletedApplyTimeMs: session.setCompletedApplyTimeMs,
        setPatchProgress: session.setPatchProgress,
        setPatchProgressByKey: session.setPatchProgressByKey,
        setProgress: session.setProgress,
      }),
      output: {
        ...activeSettings.output,
        compression: request.requestedCompression,
        outputName: request.requestedOutputName,
      },
      signal: abortController.signal,
      validation,
      workers: {
        ...activeSettings.workers,
        threads: request.resolvedThreads,
      },
    },
    patches: activePatches,
    defaultPatchBasis,
    ...(activePatchOptions ? { patchOptions: activePatchOptions } : {}),
  };
};

/** Shows a run's error. A cancelled run shows none. */
const handleApplyRunFailure = (
  { lifecycle, request, session, workflow }: ApplyDownloadOrchestrationContext,
  error: unknown,
  { abortController, bootCheckOwner }: { abortController: AbortController; bootCheckOwner: string },
): void => {
  const normalizedError = toError(error);
  // No output will come from this run, so no boot check will use the context.
  releaseBootCheckAudioContext(bootCheckOwner);
  if (abortController.signal.aborted && getErrorCode(normalizedError) === "CANCELLED") {
    lifecycle.resetCompletedOutputState();
    lifecycle.clearActiveApplyProgress();
    return;
  }
  logUiError("Apply workflow failed", normalizedError);
  session.setOutputErrorMessage(
    formatCodedErrorForDisplay(
      normalizedError,
      createBrowserLocalizer((request.activeSettings as { language?: string }).language),
    ),
  );
  lifecycle.resetCompletedOutputState();
  workflow.onError?.(normalizedError);
};

// Owns the apply-and-download workflow for the patcher session: queueing/cancellation gating, the
// AbortController lifecycle, per-stage progress fan-out, completion timing/size summary, and the
// download hand-off. Returns the primary-action handlers consumed by the output controller. The live
// context is read through a ref so the returned handlers stay stable and always see the latest session.
const useApplyDownloadOrchestration = (context: ApplyDownloadOrchestrationContext) => {
  const contextRef = useLatestRef(context);
  const settings = useRomWeaverSettings();
  const postApplyDownloadBehaviorRef = useLatestRef(
    usePostApplyDownloadBehaviorValue(settings.postApplyDownloadBehavior),
  );
  const postApplyTestBehaviorRef = useLatestRef(usePostApplyTestBehaviorValue(settings.postApplyTestBehavior));
  const verifyBootAfterApplyRef = useLatestRef(useVerifyBootAfterApplyValue(settings.verifyBootAfterApply));
  // Names this form's boot checks, so a hidden form cannot take them.
  const bootCheckOwner = useId();
  const postApplyResultRef = useRef<ApplyWorkflowResult | null>(null);
  const isNewestGameRef = useRef<() => boolean>(() => true);
  return useMemo(
    () => ({
      bootCheckOwner,
      cancelPrimaryAction: () => {
        const { lifecycle, request } = contextRef.current;
        lifecycle.setApplyQueued(false);
        if (request.busy) {
          lifecycle.cancelActiveOperation();
          lifecycle.clearActiveApplyProgress();
          lifecycle.disposeActiveOutput();
          return;
        }
        lifecycle.clearActiveApplyProgress();
      },
      runPrimaryAction: async () => {
        const currentContext = contextRef.current;
        const { lifecycle, refs, request, session, workflow } = currentContext;
        const { setApplyQueued, selectTestView } = lifecycle;
        const { applyPatches, downloadOutput, onApplyComplete } = workflow;
        const { pendingDownloadResultRef } = refs;
        const pendingDownloadResult = pendingDownloadResultRef.current;
        watchNewestGameFromClick(request, isNewestGameRef);
        prepareApplyResources(currentContext, pendingDownloadResult, {
          enabledRef: verifyBootAfterApplyRef,
          owner: bootCheckOwner,
        });
        if (!(await passApplyPrimaryGates(currentContext, pendingDownloadResult)) || isApplyRunActive(refs)) return;
        traceApplyPrimaryAction("starting apply");
        setApplyQueued(false);
        const isNewestGame = isNewestGameRef.current;
        const { abortController, validation } = beginApplyRun(currentContext);
        try {
          await waitForNextUiPaint();
          const result = await applyPatches(createApplyRunInput(currentContext, abortController, validation));
          const initialDownloadFileName = recordApplyCompletion(currentContext, result);
          // Any change that retires the output also clears the pending result.
          const isCurrent = () => pendingDownloadResultRef.current === result;
          if (claimPostApplyRun(postApplyResultRef, result)) {
            const { core, fileName, platform, retainedEntry, sourceSha1 } = describePostApplyEmulator(
              session,
              result,
              initialDownloadFileName,
            );
            await runPostApplyActions({
              addSessionEntry: addEntry,
              core,
              download: () => downloadOutput(result, initialDownloadFileName, { interactive: false }),
              downloadBehavior: postApplyDownloadBehaviorRef.current,
              fileName,
              focusDownload: focusPendingDownload,
              isCurrent,
              isNewestGame,
              onAutomaticActionFailed: () => {
                setPostApplyDownloadBehaviorOverride(
                  postApplyDownloadBehaviorWithFallback(postApplyDownloadBehaviorRef.current),
                );
              },
              onSelectTestView: selectTestView,
              output: result,
              platform,
              retainedEntry,
              setCurrentGame,
              sourceSha1,
              testBehavior: postApplyTestBehaviorRef.current,
            });
          }
          if (isCurrent()) onApplyComplete?.(result);
        } catch (error) {
          handleApplyRunFailure(currentContext, error, { abortController, bootCheckOwner });
        } finally {
          endApplyRun(currentContext, abortController);
        }
      },
    }),
    [bootCheckOwner, contextRef, postApplyDownloadBehaviorRef, postApplyTestBehaviorRef, verifyBootAfterApplyRef],
  );
};

export {
  claimPostApplyRun,
  deriveApplyCompletion,
  getPostApplyDownloadBehaviorOverride,
  getPostApplyTestBehaviorOverride,
  resetApplySessionOverrides,
  runPostApplyActions,
  setPostApplyDownloadBehaviorOverride,
  setPostApplyTestBehaviorOverride,
  setVerifyBootAfterApplyOverride,
  subscribePostApplyDownloadBehaviorOverride,
  subscribePostApplyTestBehaviorOverride,
  syncPostApplyDownloadBehaviorSetting,
  syncPostApplyTestBehaviorSetting,
  useApplyDownloadOrchestration,
  usePostApplyDownloadBehaviorValue,
  usePostApplyTestBehaviorValue,
  useVerifyBootAfterApplyValue,
};
