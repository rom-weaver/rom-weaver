import { useCallback, useEffect, useId, useRef, useState } from "react";
import { FileDiff } from "lucide-react";
import type { BrowserCreateResult, WorkflowProgress } from "../../platform/browser/browser-api.ts";
import type { CreateSettings } from "../../types/settings.ts";
import {
  getPreferredCreatePatchFormat,
  getSelectableCreatePatchFormats,
} from "../../lib/create/patch-format-limits.ts";
import { removeKnownOutputExtension } from "../../lib/output/output-name-validation.ts";
import { sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import { formatCodedErrorForDisplay } from "../../presentation/errors.ts";
import { BpsSizeCapNote } from "./bps-size-cap-note.tsx";
import { Notice } from "./components/ds/feedback.tsx";
import type { OutputCardProps } from "./components/ds/output-card.tsx";
import { OutputRunAction } from "./components/ds/workflow-output-step.tsx";
import { resolveCreateExecutionOutputName } from "./create-patch-output-model.ts";
import { FitLabel } from "./components/ds/fit-label.tsx";
import { releaseLargeEntries } from "./emulator-session-store.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { createWorkflowFormProgress, toWorkflowFileProgressProps } from "./workflow-run-hooks.ts";
import type { WorkflowFormProgressState } from "./workflow-run-hooks.ts";
import { useWorkbenchActivity } from "./workflow-form-effects.ts";

type CombinedPatchRunner = (options: {
  settings: Partial<CreateSettings>;
  signal: AbortSignal;
  onProgress: (event: WorkflowProgress) => void;
}) => Promise<BrowserCreateResult>;

type CombinedPatchSizes = {
  patchTargetSize?: number;
  lastDeclaredTargetSize?: number;
  maxKnownTargetSize?: number;
  romSize?: number;
  tailMaxWriteEnd?: number;
};

/** The patch formats the combined run can write for these sizes, and the one it will use. */
const resolveCombinedPatchFormat = (formatSizes: CombinedPatchSizes, requestedFormat: string) => {
  // Known growth MUST still constrain format limits when another patch leaves shrinking uncertain.
  // The largest known size also sets the best-first order, so the fallback matches its size bucket.
  // It is not the pair Create indexes, since an intermediate may shrink. So the BPS pair cap is left to the final size.
  const largestKnownSize = Math.max(formatSizes.romSize ?? 0, formatSizes.maxKnownTargetSize ?? 0);
  const knownTargetFormats = getSelectableCreatePatchFormats({
    applyBpsMemoryCap: false,
    modifiedSize: largestKnownSize,
  });
  // Format buckets and shrink limits keep using the largest known size for an undeclared final patch.
  const finalTargetSize = formatSizes.patchTargetSize ?? largestKnownSize;
  // BPS, UPS and VCDIFF report a target size. Other headers declare one the engine does not report,
  // and PPF, BDF, APS GBA, RUP and IPS32 can grow the output past its start. An undeclared tail starts
  // at the last declared size, or the ROM size. That holds only if every tail patch is bounded: 24-bit
  // IPS, or EBP with no write ending past tailMaxWriteEnd. Otherwise the final size is unknowable, so
  // assume the largest known size. A wrongly offered BPS is only rejected after the whole chain runs.
  const tailStartSize = formatSizes.lastDeclaredTargetSize ?? formatSizes.romSize ?? 0;
  const bpsCapTargetSize =
    formatSizes.patchTargetSize ??
    (formatSizes.tailMaxWriteEnd === undefined
      ? largestKnownSize
      : Math.max(tailStartSize, formatSizes.tailMaxWriteEnd));
  const finalTargetFormats = getSelectableCreatePatchFormats({
    bpsCapModifiedSize: bpsCapTargetSize,
    originalSize: formatSizes.romSize,
    modifiedSize: finalTargetSize,
  });
  const candidateFormats = knownTargetFormats.filter((value) => finalTargetFormats.includes(value));
  // Create rejects formats outside the size policy. A choice that no longer fits falls back to the first that does.
  const format = getPreferredCreatePatchFormat({
    automaticFormatSelection: false,
    bpsCapModifiedSize: bpsCapTargetSize,
    candidateFormats,
    modifiedSize: finalTargetSize,
    originalSize: formatSizes.romSize,
    requestedFormat,
  });
  return { bpsCapTargetSize, candidateFormats, format };
};

const CombinedPatchProgress = ({
  onCancel,
  progress,
}: {
  onCancel: () => void;
  progress: WorkflowFormProgressState | null;
}) => {
  const localizer = useUiLocalizer();
  return (
    <>
      <OutputRunAction progress={toWorkflowFileProgressProps(progress)} disabled icon={<FileDiff aria-hidden="true" />}>
        {localizer.message("ui.combinedPatch.working")}
      </OutputRunAction>
      <button className="btn ghost" onClick={onCancel} type="button">
        {localizer.message("ui.common.cancel")}
      </button>
    </>
  );
};

const CombinedPatchLabel = ({ isDone }: { isDone: boolean }) => {
  const localizer = useUiLocalizer();
  return isDone ? (
    <FitLabel full={localizer.message("ui.combinedPatch.download")} short={localizer.message("ui.common.download")} />
  ) : (
    localizer.message("ui.combinedPatch.create")
  );
};

const useCombinedPatch = ({
  originals,
  run,
  revision,
  name,
  ready,
  disabled,
  patchType,
  defaultPatchType,
  onPatchTypeChange,
  romSize,
  patchTargetSize,
  lastDeclaredTargetSize,
  maxKnownTargetSize,
  tailMaxWriteEnd,
  settings,
  onComplete,
  onError,
}: {
  /** The ROM files the patches apply to, handed on with the finished patch. */
  originals?: readonly unknown[];
  run: CombinedPatchRunner;
  revision: string;
  name: string;
  ready: boolean;
  disabled: boolean;
  patchType?: string;
  defaultPatchType?: string;
  onPatchTypeChange?: (value: string) => void;
  romSize?: number;
  patchTargetSize?: number;
  lastDeclaredTargetSize?: number;
  maxKnownTargetSize?: number;
  tailMaxWriteEnd?: number;
  settings?: CreateSettings;
  onComplete?: (result: BrowserCreateResult) => void;
  onError?: (error: Error) => void;
}) => {
  const localizer = useUiLocalizer();
  const [fileName, setFileName] = useState("");
  const [internalFormat, setInternalFormat] = useState(defaultPatchType || "bps");
  // Preparing the run re-stages its sources and briefly clears their sizes, so a running job MUST keep the sizes it started with.
  const [runSizes, setRunSizes] = useState<CombinedPatchSizes | null>(null);
  const formatSizes = runSizes ?? {
    patchTargetSize,
    lastDeclaredTargetSize,
    maxKnownTargetSize,
    romSize,
    tailMaxWriteEnd,
  };
  const { bpsCapTargetSize, candidateFormats, format } = resolveCombinedPatchFormat(
    formatSizes,
    patchType || internalFormat,
  );
  const setFormat = (value: string) => {
    setInternalFormat(value);
    onPatchTypeChange?.(value);
  };
  const [busy, setBusy] = useState(false);
  const [isSavingAgain, setIsSavingAgain] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<WorkflowFormProgressState | null>(null);
  const [completed, setCompleted] = useState<BrowserCreateResult | null>(null);
  const controller = useRef<AbortController | null>(null);
  const output = useRef<BrowserCreateResult | null>(null);
  const notifiedOutput = useRef<BrowserCreateResult | null>(null);
  const generation = useRef<{ revision: string; settingsSignature: string } | null>(null);
  // Preparing the run re-estimates the caller's display name, so a running job MUST keep the name it started with.
  const [runName, setRunName] = useState<string | null>(null);
  const resolvedName =
    sanitizeTypedOutputName(fileName) ||
    `${removeKnownOutputExtension(sanitizeTypedOutputName(runName ?? name) || "combined")}-combined`;
  const executionSettings: Partial<CreateSettings> = {
    ...settings,
    format: format as CreateSettings["format"],
    output: {
      ...settings?.output,
      compression: "none",
      outputName: resolveCreateExecutionOutputName(resolvedName, format),
    },
  };
  const settingsSignature = JSON.stringify(executionSettings);
  const disposeOutput = useCallback(() => {
    const previous = output.current;
    output.current = null;
    notifiedOutput.current = null;
    if (previous) void previous.output.dispose().catch(() => undefined);
  }, []);
  useEffect(() => {
    generation.current = { revision, settingsSignature };
    controller.current?.abort();
    controller.current = null;
    disposeOutput();
    setCompleted(null);
    setError("");
    setRunName(null);
    setRunSizes(null);
    setBusy(false);
    setProgress(null);
    return () => {
      generation.current = null;
      controller.current?.abort();
      controller.current = null;
      disposeOutput();
    };
  }, [disposeOutput, revision, settingsSignature]);
  /** Run the job and keep its output. Drop it and answer null when another run replaced this one. */
  const createOutput = async (signal: AbortSignal, isCurrent: () => boolean) => {
    // The run start reported below closes a paused disc-sized game only after a render. Free its memory first.
    releaseLargeEntries({ announce: true });
    const result = await run({
      settings: executionSettings,
      signal,
      onProgress: (event) => {
        if (isCurrent()) setProgress(createWorkflowFormProgress(event, "create"));
      },
    });
    if (!isCurrent()) {
      await result.output.dispose();
      return null;
    }
    output.current = result;
    setCompleted(result);
    void result.output.prepareDownload?.().catch(() => undefined);
    return result;
  };
  const deliverOutput = async (result: BrowserCreateResult, cached: boolean, isCurrent: () => boolean) => {
    await result.output.saveAs(cached ? { interactive: true } : undefined);
    if (!isCurrent()) return;
    if (notifiedOutput.current !== result) {
      notifiedOutput.current = result;
      onComplete?.(result);
    }
  };
  const reportFailure = (reason: unknown) => {
    const normalized = reason instanceof Error ? reason : new Error(String(reason));
    setError(formatCodedErrorForDisplay(normalized, localizer));
    onError?.(normalized);
  };
  const runPatch = async () => {
    if (controller.current || disabled || !ready) return;
    const currentGeneration = generation.current;
    const abortController = new AbortController();
    controller.current = abortController;
    setRunName(name);
    setRunSizes(formatSizes);
    setBusy(true);
    setIsSavingAgain(output.current !== null);
    setError("");
    const isCurrent = () => !abortController.signal.aborted && currentGeneration === generation.current;
    try {
      const cached = output.current;
      const result = cached ?? (await createOutput(abortController.signal, isCurrent));
      if (result) await deliverOutput(result, !!cached, isCurrent);
    } catch (reason) {
      if (!isCurrent()) return;
      reportFailure(reason);
    } finally {
      if (controller.current === abortController) {
        controller.current = null;
        setRunName(null);
        setRunSizes(null);
        setBusy(false);
        setProgress(null);
      }
    }
  };
  const outputProps: OutputCardProps = {
    fileName: fileName || resolvedName,
    fileNameId: "rom-weaver-combined-patch-name",
    fileNameLabel: localizer.message("ui.combinedPatch.filename"),
    onFileNameChange: setFileName,
    format,
    outputExtensions: [format],
    formatId: "rom-weaver-combined-patch-format",
    formatLabel: localizer.message("ui.combinedPatch.format"),
    // candidateFormats already satisfy the final size policy, including the BPS pair cap.
    formatOptions: candidateFormats.map((value) => ({ label: `.${value}`, value })),
    onFormatChange: setFormat,
    disabled: disabled || busy,
    action: (
      <>
        <p className="patch-off-note">{localizer.message("ui.combinedPatch.description")}</p>
        <BpsSizeCapNote modifiedSize={bpsCapTargetSize} originalSize={formatSizes.romSize} />
        {error ? (
          <Notice copyDetails level="error">
            {error}
          </Notice>
        ) : null}
        {busy ? (
          <CombinedPatchProgress onCancel={() => controller.current?.abort()} progress={progress} />
        ) : (
          <OutputRunAction
            disabled={disabled || !ready}
            icon={<FileDiff aria-hidden="true" />}
            onClick={() => void runPatch()}
          >
            <CombinedPatchLabel isDone={!!completed} />
          </OutputRunAction>
        )}
      </>
    ),
  };
  useWorkbenchActivity(useId(), {
    busy,
    completed: Boolean(completed),
    failed: !!error,
    queued: false,
    saving: isSavingAgain,
    tool: "combined patch",
  });
  return {
    busy,
    done: Boolean(completed),
    originals: (originals ?? []).filter((source) => source instanceof File),
    output: completed?.output,
    outputProps,
    run: runPatch,
    cancel: () => controller.current?.abort(),
  };
};

export { useCombinedPatch };
