import { canTestOriginal, testOriginal } from "../../public/react/test-original.ts";
import { Download, FileArchive } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { getFileNameWithoutExtension } from "../../lib/input/path-utils.ts";
import { getLiteralFileNameExtension, getOutputExtensions } from "../../lib/output/output-name-validation.ts";
import { sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import { createLogger } from "../../lib/logging.ts";
import { describeAgentSource, useAgentWorkflow } from "../agent/workflow-registry.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { buildOutputCompressionPanel } from "../../public/react/components/ds/compress-panel.tsx";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { FileCard } from "../../public/react/components/ds/file-card.tsx";
import { StageStatus, stageBarValue } from "../../public/react/components/ds/staging-meta.tsx";
import { GhostSteps } from "../../public/react/components/ds/ghost-steps.tsx";
import { UnifiedDropZone } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { COMPRESS_FORMAT_GUIDES, localizeGuides, WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";
import { OutputRunAction, WorkflowOutputStep } from "../../public/react/components/ds/workflow-output-step.tsx";
import { buildCompressPanel } from "../../public/react/compress-options.ts";
import { createOutputOptions } from "../../public/react/output-view-model.ts";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import {
  allowsDefaultCompressionSpecial,
  getDefaultCompressionArchive,
  getDefaultCompressionMode,
  toApplyWorkflowSettings,
  useRomWeaverSettings,
  useUiLocalizer,
} from "../../public/react/settings-context.tsx";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import {
  compressFiles,
  ContainerInputRejectedError,
  type CompressSource,
  getCompressFormats,
  getDefaultCompressFormat,
  isOpenableCompressInput,
  type ValidatedCompressInput,
  validateCompressInputs,
} from "../compress-service.ts";
import { useCompressArchiveInputs } from "./compress-archive-inputs.tsx";
import { ConvertAnotherButton, createConvertAnother } from "./compress-convert-another.tsx";
import { TrimToXisoNotice } from "./compress-trim-notice.tsx";

// The localized wording for an input the chosen container cannot hold.
const CONTAINER_REJECTION_MESSAGES = {
  rvz: "ui.compress.rvzNeedsDisc",
  z3ds: "ui.compress.z3dsNeeds3ds",
} as const;

type CompressFormProps = {
  pageDrop?: PageFileDrop | null;
  onSessionChange?: (active: boolean) => void;
  /** The container to select once the added files can make one; a manual choice cancels it. */
  requestedFormat?: string;
  /** Hands the staged files to the Trim page; Compress cannot write an XISO, Trim can. */
  onUseFilesInTrim?: (files: File[]) => void;
};
type CompressionFormat = ReturnType<typeof getCompressFormats>[number];
/** `validated` is the one probe of `files`; the run reuses it instead of probing again. */
type InputInfo = {
  files: File[];
  formats: CompressionFormat[];
  source: CompressSource | null;
  validated: ValidatedCompressInput | null;
};
const logger = createLogger("compress-form");
const BIN_NAME = /\.bin$/i;
const SHEET_NAME = /\.(?:cue|gdi)$/i;
let browserRuntimeLoad: Promise<WorkflowRuntime> | undefined;
// Staging shares one dynamic import of the runtime across file sets.
const loadBrowserRuntime = (): Promise<WorkflowRuntime> => {
  browserRuntimeLoad ??= import("../../platform/browser/workflow-runtime.ts").then(
    (module) => module.browserRuntime,
    (cause: unknown) => {
      browserRuntimeLoad = undefined;
      throw cause;
    },
  );
  return browserRuntimeLoad;
};

const disposeOutput = (output: PublicOutput | null) => {
  void output?.dispose().catch((cause: unknown) => logger.warn("Output cleanup failed", { cause }));
};

const CompressForm = ({ pageDrop, onSessionChange, onUseFilesInTrim, requestedFormat }: CompressFormProps) => {
  const localizer = useUiLocalizer();
  const settings = useRomWeaverSettings();
  const [stagedFiles, setStagedFiles] = useState<Array<{ file: File; id: number; sourceName?: string }>>([]);
  const files = useMemo(() => stagedFiles.map((entry) => entry.file), [stagedFiles]);
  const nextFileId = useRef(0);
  const [inputInfo, setInputInfo] = useState<InputInfo | null>(null);
  const [selectedFormat, setSelectedFormat] = useState<string>("");
  const [wantedFormat, setWantedFormat] = useState<string | null>(requestedFormat ?? null);
  const [outputName, setOutputName] = useState("");
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [output, setOutput] = useState<PublicOutput | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [progress, setProgress] = useState<{ label: string; percent: number | null } | null>(null);
  const [error, setError] = useState("");
  const outputRef = useRef<PublicOutput | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);
  const handledDropRef = useRef(0);
  const nextId = useCallback(() => ++nextFileId.current, []);
  const addStaged = useCallback((entries: Array<{ file: File; id: number; sourceName?: string }>) => {
    if (entries.length) setStagedFiles((previous) => [...previous, ...entries]);
  }, []);
  const {
    cancel: cancelOpening,
    dialog: selectionDialog,
    open: openArchive,
    pending: pendingArchives,
    release: releaseArchiveEntry,
  } = useCompressArchiveInputs({ nextId, onAdd: addStaged, onError: setError });
  const opening = pendingArchives.length > 0;
  const staging = opening || (files.length > 0 && inputInfo?.files !== files);
  const disabled = busy || downloadBusy;
  const activeSettings = { ...settings, ...overrides };
  const formats = inputInfo?.files === files ? inputInfo.formats : [];
  const defaultCompressionMode = getDefaultCompressionMode(settings);
  const archiveDefault = getDefaultCompressionArchive(defaultCompressionMode);
  const fallbackFormat = archiveDefault === "7z" ? "7z" : "zip";
  const defaultFormat =
    inputInfo?.files === files && inputInfo.validated
      ? getDefaultCompressFormat(inputInfo.validated, {
          allowSpecial: allowsDefaultCompressionSpecial(defaultCompressionMode),
          fallback: fallbackFormat,
        })
      : fallbackFormat;
  const format = formats.find((value) => value === selectedFormat) || defaultFormat;
  const source = inputInfo?.files === files ? inputInfo.source : null;
  const formatOptions = createOutputOptions(formats, source);
  const panel = buildCompressPanel(format, activeSettings, source);
  // Entries from an opened archive are named after the archive rather than whichever entry came first.
  const generatedName = getFileNameWithoutExtension(stagedFiles[0]?.sourceName || files[0]?.name || "archive");
  const name = outputName || generatedName;
  const totalSize = files.reduce((sum, file) => sum + file.size, 0);

  // A lone track names no sheet, so the disc layout is unknown until its cue or gdi arrives.
  const needsSheet =
    files.some((file) => BIN_NAME.test(file.name)) && !files.some((file) => SHEET_NAME.test(file.name));

  const clearOutput = useCallback(() => {
    disposeOutput(outputRef.current);
    outputRef.current = null;
    setOutput(null);
  }, []);

  const stageFiles = useCallback(
    (added: File[]) => {
      if (!added.length || disabled) return;
      clearOutput();
      setError("");
      addStaged(added.filter((file) => !isOpenableCompressInput(file)).map((file) => ({ file, id: nextId() })));
      for (const file of added.filter(isOpenableCompressInput)) void openArchive(file);
    },
    [addStaged, clearOutput, disabled, nextId, openArchive],
  );

  const convertAnother = createConvertAnother({
    cancelOpening,
    pendingArchives,
    releaseArchiveEntry,
    setOutputName,
    setStagedFiles,
    stageFiles,
    stagedFiles,
  });

  useEffect(() => {
    let current = true;
    if (!files.length) return;
    void validateCompressInputs(files, loadBrowserRuntime).then(
      (validated) => {
        if (current)
          setInputInfo({ files, formats: getCompressFormats(validated), source: validated.source, validated });
      },
      (cause: unknown) => {
        if (!current) return;
        setInputInfo({ files, formats: ["zip", "7z"], source: null, validated: null });
        setError(cause instanceof Error ? cause.message : String(cause));
      },
    );
    return () => {
      current = false;
    };
  }, [files]);

  useEffect(() => {
    setWantedFormat(requestedFormat ?? null);
  }, [requestedFormat]);

  useEffect(() => {
    if (!wantedFormat || opening || inputInfo?.files !== files || needsSheet) return;
    if (!inputInfo.formats.some((value) => value === wantedFormat)) return;
    setSelectedFormat(wantedFormat);
    setWantedFormat(null);
  }, [files, inputInfo, needsSheet, opening, wantedFormat]);

  useEffect(() => {
    if (!pageDrop || pageDrop.id === handledDropRef.current) return;
    handledDropRef.current = pageDrop.id;
    if (pageDrop.requestedFormat && !disabled) setWantedFormat(pageDrop.requestedFormat);
    stageFiles(pageDrop.files);
    pageDrop.onConsumed?.();
  }, [disabled, pageDrop, stageFiles]);

  useEffect(() => {
    onSessionChange?.(files.length > 0 || opening || !!output);
  }, [files.length, onSessionChange, opening, output]);

  useEffect(() => {
    let state: "running" | "staging" | "failed" | "done" | "ready" | "idle" = "idle";
    if (busy || downloadBusy) state = "running";
    else if (staging) state = "staging";
    else if (error) state = "failed";
    else if (output) state = "done";
    else if (files.length) state = "ready";
    setWorkbenchActivity("compress-form", { saving: downloadBusy && !busy, state });
  }, [busy, downloadBusy, error, files.length, output, staging]);

  useEffect(
    () => () => {
      runIdRef.current += 1;
      abortRef.current?.abort();
      disposeOutput(outputRef.current);
      setWorkbenchActivity("compress-form", { state: "idle" });
    },
    [],
  );

  const run = async () => {
    if (disabled || staging || !files.length) return;
    const runId = ++runIdRef.current;
    const abort = new AbortController();
    abortRef.current = abort;
    clearOutput();
    setBusy(true);
    setProgress(null);
    setError("");
    try {
      const { browserRuntime } = await import("../../platform/browser/workflow-runtime.ts");
      const options = toApplyWorkflowSettings(activeSettings);
      const result = await compressFiles(
        files,
        {
          ...options,
          output: {
            ...options.output,
            compression: format,
            outputName: sanitizeTypedOutputName(name) || generatedName,
          },
          signal: abort.signal,
          onLog: options.logging?.sink,
          onProgress: (event) => {
            if (runId !== runIdRef.current || abort.signal.aborted) return;
            setProgress((previous) => ({
              label: event.label || previous?.label || "",
              percent: typeof event.percent === "number" ? event.percent : (previous?.percent ?? null),
            }));
          },
        },
        browserRuntime,
        inputInfo?.validated ?? undefined,
      );
      if (abort.signal.aborted || runId !== runIdRef.current) {
        await result.dispose();
        return;
      }
      outputRef.current = result;
      setOutput(result);
    } catch (cause) {
      if (!abort.signal.aborted && runId === runIdRef.current) {
        setError(
          cause instanceof ContainerInputRejectedError
            ? localizer.message(CONTAINER_REJECTION_MESSAGES[cause.format], { name: cause.fileName })
            : cause instanceof Error
              ? cause.message
              : String(cause),
        );
      }
    } finally {
      if (runId === runIdRef.current) {
        abortRef.current = null;
        setBusy(false);
        setProgress(null);
      }
    }
  };

  const download = async () => {
    if (!output || disabled) return;
    const runId = runIdRef.current;
    setDownloadBusy(true);
    setError("");
    try {
      // The output MUST stay alive after saveAs returns while the browser reads the download.
      await output.saveAs({ fileName: output.fileName, interactive: true });
    } catch (cause) {
      if (runId === runIdRef.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (runId === runIdRef.current) setDownloadBusy(false);
    }
  };

  useAgentWorkflow("compress", {
    getState: () => ({
      sources: files.map(describeAgentSource),
      pendingArchives: pendingArchives.map(({ id, name: archiveName, percent, phase, size }) => ({
        id,
        name: archiveName,
        percent,
        phase,
        size,
      })),
      busy,
      downloadBusy,
      staging,
      progress,
      error: error || null,
      options: { format, outputName: name, overrides },
      output: output ? { id: output.path, fileName: output.fileName, size: output.size } : null,
    }),
    actions: {
      run: {
        description: "Compress the staged files with the current options.",
        enabled: !(disabled || staging) && files.length > 0,
        execute: run,
      },
      download: {
        description: "Download the compressed output.",
        enabled: !!output && !disabled,
        execute: download,
      },
      cancel: {
        description: "Cancel the active compression or archive opening.",
        enabled: busy || opening,
        execute: () => {
          if (busy) abortRef.current?.abort();
          for (const archive of pendingArchives) cancelOpening(archive.id);
        },
      },
    },
  });

  return (
    <section className="panel compress-tool" id="compress-container">
      <UnifiedDropZone
        addLabel={localizer.message("ui.drop.addFiles")}
        afterDropZone={
          stagedFiles.length || opening ? (
            <div className="cards compress-files">
              {stagedFiles.map(({ file, id }) => (
                <FileCard
                  key={id}
                  meta={<span className="fsize mono">{formatByteSize(file.size)}</span>}
                  name={<span className="nm mono">{file.name}</span>}
                  {...(canTestOriginal(undefined, file.name)
                    ? { onTest: () => void testOriginal(file), testLabel: localizer.message("ui.apply.testOriginal") }
                    : {})}
                  onRemove={
                    disabled
                      ? undefined
                      : () => {
                          clearOutput();
                          setError("");
                          releaseArchiveEntry(id);
                          setStagedFiles((previous) => previous.filter((entry) => entry.id !== id));
                        }
                  }
                  removeLabel={localizer.message("ui.compress.removeFile", { name: file.name })}
                />
              ))}
              {pendingArchives.map((archive) => (
                <FileCard
                  className="pending-card"
                  key={archive.id}
                  meta={
                    <>
                      <span className="fsize mono">{formatByteSize(archive.size)}</span>
                      <StageStatus
                        id={`compress-open-${archive.id}`}
                        label={localizer.message(
                          archive.phase === "reading" ? "ui.compress.reading" : "ui.compress.opening",
                        )}
                        percent={archive.percent}
                      />
                    </>
                  }
                  name={<span className="nm mono">{archive.name}</span>}
                  onRemove={() => cancelOpening(archive.id)}
                  removeLabel={localizer.message("ui.compress.removeFile", { name: archive.name })}
                  stageBar={stageBarValue(true, archive.percent)}
                />
              ))}
            </div>
          ) : null
        }
        big={!(files.length || opening)}
        disabled={disabled}
        extraGuides={localizeGuides(COMPRESS_FORMAT_GUIDES, localizer.locale)}
        guide={WORKFLOW_GUIDES.compress}
        heroLabel={localizer.message("ui.compress.drop")}
        heroLabelCoarse={localizer.message("ui.compress.tap")}
        info={<p>{localizer.message("ui.compress.local")}</p>}
        inputId="compress-input-picker"
        lead={{
          line1: "ui.hero.compressThesis",
          description: "ui.hero.compressDescription",
        }}
        onFiles={stageFiles}
      />
      {files.length ? (
        <WorkflowOutputStep
          action={
            <OutputRunAction
              disabled={disabled || staging}
              download={output ? { name: output.fileName, size: formatByteSize(output.size) } : undefined}
              icon={output ? <Download aria-hidden="true" /> : <FileArchive aria-hidden="true" />}
              onClick={() => void (output ? download() : run())}
              progress={
                busy
                  ? {
                      label: progress?.label || localizer.message("ui.compress.running"),
                      percent: progress?.percent ?? null,
                      value: typeof progress?.percent === "number" ? `${Math.round(progress.percent)}%` : "",
                      onCancel: () => abortRef.current?.abort(),
                    }
                  : undefined
              }
            >
              {localizer.message("ui.compress.run")}
            </OutputRunAction>
          }
          compress={buildOutputCompressionPanel({
            disabled,
            fields: panel?.fields,
            note: panel?.note,
            onFieldChange: (key, value, updates) => {
              clearOutput();
              setOverrides((previous) => ({ ...previous, ...(updates || { [key]: value }) }));
            },
          })}
          disabled={disabled || staging}
          fileName={name}
          fileNameLabel={localizer.message("ui.apply.outputFilename")}
          format={format}
          // Compress saves the container itself, so its extension leads the warning.
          outputExtensions={[
            ...getOutputExtensions([], format, { inputFileName: files[0]?.name }),
            ...files.map((file) => getLiteralFileNameExtension(file.name)),
          ]}
          formatOptions={formatOptions}
          meta={<span className="rb mono">{formatByteSize(totalSize)}</span>}
          num="2"
          onFileNameChange={(value) => {
            clearOutput();
            setOutputName(value);
          }}
          onFormatChange={(value) => {
            clearOutput();
            setWantedFormat(null);
            setSelectedFormat(value);
          }}
          secondary={
            <ConvertAnotherButton disabled={disabled} format={format} hasOutput={!!output} onFiles={convertAnother} />
          }
          title={localizer.message("ui.apply.outputOptions.output")}
          woven={!!output}
        />
      ) : (
        <GhostSteps steps={[{ num: "2", title: localizer.message("ui.apply.outputOptions.output") }]} />
      )}
      <TrimToXisoNotice
        files={files}
        onUseFilesInTrim={onUseFilesInTrim}
        platform={source?.metadata?.platform}
        sourceName={stagedFiles[0]?.sourceName}
        staging={staging}
      />
      {wantedFormat && needsSheet && !staging ? (
        <Notice level="info">
          {localizer.message("ui.compress.addCueSheet", { format: wantedFormat.toUpperCase() })}
        </Notice>
      ) : null}
      {error ? (
        <Notice level="error" onDismiss={() => setError("")} onRetry={() => void run()}>
          {error}
        </Notice>
      ) : null}
      {selectionDialog}
    </section>
  );
};

export { CompressForm, type CompressFormProps };
