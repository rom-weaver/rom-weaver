import { Download, Repeat } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { getFileNameWithoutExtension } from "../../lib/input/path-utils.ts";
import { getLiteralFileNameExtension, getOutputExtensions } from "../../lib/output/output-name-validation.ts";
import { sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { buildOutputCompressionPanel } from "../../public/react/components/ds/compress-panel.tsx";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { FileCard } from "../../public/react/components/ds/file-card.tsx";
import { GhostSteps } from "../../public/react/components/ds/ghost-steps.tsx";
import { UnifiedDropZone } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { OutputRunAction, WorkflowOutputStep } from "../../public/react/components/ds/workflow-output-step.tsx";
import { buildCompressPanel } from "../../public/react/compress-options.ts";
import { createOutputOptions } from "../../public/react/output-view-model.ts";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import {
  allowsDefaultCompressionSpecial,
  getDefaultCompressionArchive,
  getDefaultCompressionMode,
  useRomWeaverSettings,
  useUiLocalizer,
} from "../../public/react/settings-context.tsx";
import { localizeGuides, WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";
import { describeAgentSource, useAgentWorkflow } from "../agent/workflow-registry.ts";
import {
  type CompressSource,
  loadBrowserRuntime,
  type ValidatedCompressInput,
  validateCompressInputs,
} from "../compress-service.ts";
import {
  type ConvertFormat,
  getConvertFormats,
  getDefaultConvertFormat,
  RAW_OUTPUT,
  selectConvertExtractSource,
} from "../convert-service.ts";
import { type ExtractSelection, percentText, skippedNotice } from "../extract-service.ts";
import { useCompressRun } from "../use-compress-run.ts";
import { useExtractSession } from "../use-extract-session.ts";
import { ExtractSplitModal } from "./extract-split-modal.tsx";

type ConvertFormProps = {
  pageDrop?: PageFileDrop | null;
  onSessionChange?: (active: boolean) => void;
};
/** `validated` is the one probe of `files`; a compress run reuses it instead of probing again. */
type InputInfo = {
  files: File[];
  formats: ConvertFormat[];
  source: CompressSource | null;
  validated: ValidatedCompressInput | null;
};
type StagedFile = { file: File; id: number };

const ACTIVITY_KEY = "convert-form";
// A set that fails validation can still be archived, which is what Compress offers it too.
const UNVALIDATED_FORMATS: ConvertFormat[] = ["zip", "7z"];

/** The name a single extracted output saves under: its own, or a typed name with its own extension. */
const singleOutputName = (typedName: string, outputFileName: string): string => {
  if (!typedName) return outputFileName;
  const extension = getLiteralFileNameExtension(outputFileName);
  return extension ? `${typedName}.${extension}` : typedName;
};

/**
 * Converts one staged set in a single hop: a raw ROM or disc image compresses to the chosen format, and a
 * compressed file or archive extracts to its raw files. Compress and Extract keep their wider features.
 */
const ConvertForm = ({ pageDrop, onSessionChange }: ConvertFormProps) => {
  const localizer = useUiLocalizer();
  const settings = useRomWeaverSettings();
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const files = useMemo(() => stagedFiles.map((entry) => entry.file), [stagedFiles]);
  const nextFileId = useRef(0);
  const handledDropRef = useRef(0);
  const [inputInfo, setInputInfo] = useState<InputInfo | null>(null);
  const [validationError, setValidationError] = useState("");
  const [runFormat, setRunFormat] = useState("");
  const [selectedFormat, setSelectedFormat] = useState("");
  const [outputName, setOutputName] = useState("");
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [extractSelection, setExtractSelection] = useState<ExtractSelection | null>(null);
  const [skippedDismissed, setSkippedDismissed] = useState(false);
  const compressRun = useCompressRun(localizer);
  const extractSession = useExtractSession(localizer);

  const busy = compressRun.busy || extractSession.busy;
  const downloadBusy = compressRun.downloadBusy || extractSession.downloadBusy;
  const disabled = busy || downloadBusy;
  const staging = files.length > 0 && inputInfo?.files !== files;
  const current = inputInfo?.files === files ? inputInfo : null;
  const activeSettings = { ...settings, ...overrides };
  const defaultCompressionMode = getDefaultCompressionMode(settings);
  const fallbackFormat = getDefaultCompressionArchive(defaultCompressionMode) === "7z" ? "7z" : "zip";
  const formats = current?.formats ?? [];
  const defaultFormat = current?.validated
    ? getDefaultConvertFormat(current.validated, {
        allowSpecial: allowsDefaultCompressionSpecial(defaultCompressionMode),
        fallback: fallbackFormat,
      })
    : fallbackFormat;
  const activeFormat = compressRun.busy || compressRun.output ? runFormat : selectedFormat;
  const format = formats.find((value) => value === activeFormat) || defaultFormat;
  const isRaw = format === RAW_OUTPUT;
  const source = current?.source ?? null;
  const formatOptions = createOutputOptions(formats, source, { [RAW_OUTPUT]: localizer.message("ui.convert.raw") });
  const panel = isRaw ? null : buildCompressPanel(format, activeSettings, source);
  const generatedName = getFileNameWithoutExtension(files[0]?.name || "converted");
  const typedName = sanitizeTypedOutputName(outputName);
  const name = typedName || sanitizeTypedOutputName(generatedName) || generatedName;
  const totalSize = files.reduce((sum, file) => sum + file.size, 0);
  const extractOutputs = extractSession.outputs;
  const zipFileName = `${name}.zip`;
  const singleExtractOutput = extractOutputs.length === 1 ? extractOutputs[0] : undefined;
  const hasOutput = isRaw ? extractOutputs.length > 0 : !!compressRun.output;
  const error = validationError || compressRun.error || extractSession.error;
  const progress = isRaw ? extractSession.progress || extractSession.zipProgress : compressRun.progress;

  const { clearOutput: clearCompressOutput, setError: setCompressError } = compressRun;
  const { reset: resetExtract, setError: setExtractError } = extractSession;

  const clearOutputs = useCallback(() => {
    clearCompressOutput();
    resetExtract();
    setExtractSelection(null);
  }, [clearCompressOutput, resetExtract]);

  const clearErrors = useCallback(() => {
    setValidationError("");
    setCompressError("");
    setExtractError("");
  }, [setCompressError, setExtractError]);

  const stageFiles = useCallback(
    (added: File[]) => {
      if (!added.length || disabled) return;
      clearOutputs();
      clearErrors();
      setStagedFiles((previous) => [...previous, ...added.map((file) => ({ file, id: ++nextFileId.current }))]);
    },
    [clearErrors, clearOutputs, disabled],
  );

  useEffect(() => {
    let isCurrent = true;
    if (!files.length) return;
    void validateCompressInputs(files, loadBrowserRuntime).then(
      (validated) => {
        if (isCurrent)
          setInputInfo({ files, formats: getConvertFormats(validated), source: validated.source, validated });
      },
      (cause: unknown) => {
        if (!isCurrent) return;
        setInputInfo({ files, formats: UNVALIDATED_FORMATS, source: null, validated: null });
        setValidationError(cause instanceof Error ? cause.message : String(cause));
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [files]);

  useEffect(() => {
    if (!pageDrop || pageDrop.id === handledDropRef.current) return;
    handledDropRef.current = pageDrop.id;
    stageFiles(pageDrop.files);
    pageDrop.onConsumed?.();
  }, [pageDrop, stageFiles]);

  useEffect(() => {
    onSessionChange?.(files.length > 0 || hasOutput);
  }, [files.length, hasOutput, onSessionChange]);

  useEffect(() => {
    let state: "running" | "staging" | "failed" | "done" | "ready" | "idle" = "idle";
    if (disabled) state = "running";
    else if (staging) state = "staging";
    else if (error) state = "failed";
    else if (hasOutput) state = "done";
    else if (files.length) state = "ready";
    setWorkbenchActivity(ACTIVITY_KEY, { saving: downloadBusy && !busy, state });
  }, [busy, disabled, downloadBusy, error, files.length, hasOutput, staging]);

  useEffect(() => () => setWorkbenchActivity(ACTIVITY_KEY, { state: "idle" }), []);

  const run = async () => {
    if (disabled || staging || !files.length) return;
    clearErrors();
    if (format !== RAW_OUTPUT) {
      setRunFormat(format);
      await compressRun.run({
        files,
        format,
        outputName: name,
        settings: activeSettings,
        validated: current?.validated ?? undefined,
      });
      return;
    }
    const selection = selectConvertExtractSource(files);
    if (!selection) return;
    compressRun.clearOutput();
    setExtractSelection(selection);
    setSkippedDismissed(false);
    await extractSession.startExtract(selection.file, selection.companions);
  };

  const downloadRaw = async () => {
    if (extractSession.writtenZip) {
      await extractSession.downloadZip(zipFileName);
      return;
    }
    const single = singleExtractOutput ? singleOutputName(typedName, singleExtractOutput.fileName) : undefined;
    await extractSession.download(
      extractOutputs.map((output) => output.path),
      { single, zip: zipFileName },
    );
  };

  const download = () => (isRaw ? downloadRaw() : compressRun.download());

  const downloadMeta = (() => {
    if (!isRaw) {
      const output = compressRun.output;
      return output ? { name: output.fileName, size: formatByteSize(output.size) } : undefined;
    }
    if (!extractOutputs.length) return undefined;
    const size = formatByteSize(extractOutputs.reduce((sum, output) => sum + output.size, 0));
    return singleExtractOutput
      ? { name: singleOutputName(typedName, singleExtractOutput.fileName), size }
      : { name: zipFileName, size };
  })();

  const cancel = () => {
    compressRun.cancel();
    extractSession.cancel();
  };

  const removeFile = (id: number) => {
    clearOutputs();
    clearErrors();
    setStagedFiles((previous) => previous.filter((entry) => entry.id !== id));
  };

  useAgentWorkflow("convert", {
    getState: () => ({
      sources: files.map(describeAgentSource),
      busy,
      downloadBusy,
      staging,
      progress,
      error: error || null,
      splitChoiceRequired: !!extractSession.splitPrompt,
      options: { format, formats, outputName: name, overrides },
      output: downloadMeta ? { fileName: downloadMeta.name } : null,
    }),
    actions: {
      run: {
        description: "Convert the staged files to the selected format in one step.",
        enabled: !(disabled || staging) && files.length > 0,
        execute: run,
      },
      download: {
        description: "Download the converted output; several extracted files download as one ZIP.",
        enabled: hasOutput && !disabled,
        execute: download,
      },
      cancel: {
        description: "Cancel the active conversion or download.",
        enabled: disabled,
        execute: cancel,
      },
    },
  });

  const skipped = extractSelection && !skippedDismissed ? extractSelection.skipped : [];

  return (
    <section className="panel convert-tool" id="convert-container">
      <UnifiedDropZone
        addLabel={localizer.message("ui.drop.addFiles")}
        afterDropZone={
          stagedFiles.length ? (
            <div className="cards compress-files">
              {stagedFiles.map(({ file, id }) => (
                <FileCard
                  key={id}
                  meta={<span className="fsize mono">{formatByteSize(file.size)}</span>}
                  name={<span className="nm mono">{file.name}</span>}
                  onRemove={disabled ? undefined : () => removeFile(id)}
                  removeLabel={localizer.message("ui.compress.removeFile", { name: file.name })}
                />
              ))}
            </div>
          ) : null
        }
        big={!files.length}
        disabled={disabled}
        extraGuides={localizeGuides([WORKFLOW_GUIDES.extract], localizer.locale)}
        guide={WORKFLOW_GUIDES.compress}
        heroLabel={localizer.message("ui.convert.drop")}
        heroLabelCoarse={localizer.message("ui.convert.tap")}
        info={<p>{localizer.message("ui.convert.local")}</p>}
        inputId="convert-input-picker"
        lead={{ line1: "ui.hero.convertThesis", description: "ui.hero.convertDescription" }}
        multiple
        onFiles={stageFiles}
      />
      {files.length ? (
        <WorkflowOutputStep
          action={
            <OutputRunAction
              disabled={disabled || staging}
              download={downloadMeta}
              icon={hasOutput ? <Download aria-hidden="true" /> : <Repeat aria-hidden="true" />}
              id="convert-run"
              onClick={() => void (hasOutput ? download() : run())}
              progress={
                busy || progress
                  ? {
                      label: progress?.label || localizer.message("ui.convert.running"),
                      percent: progress?.percent ?? null,
                      value: percentText(progress?.percent ?? null),
                      onCancel: cancel,
                    }
                  : undefined
              }
            >
              {localizer.message("ui.convert.run")}
            </OutputRunAction>
          }
          compress={buildOutputCompressionPanel({
            disabled,
            fields: panel?.fields,
            note: panel?.note,
            onFieldChange: (key, value, updates) => {
              clearOutputs();
              setOverrides((previous) => ({ ...previous, ...(updates || { [key]: value }) }));
            },
          })}
          disabled={disabled || staging}
          fileName={outputName || generatedName}
          fileNameLabel={localizer.message("ui.apply.outputFilename")}
          format={format}
          formatOptions={formatOptions}
          formatPending={staging}
          meta={<span className="rb mono">{formatByteSize(totalSize)}</span>}
          num="2"
          onFileNameChange={(value) => {
            clearOutputs();
            setOutputName(value);
          }}
          onFormatChange={(value) => {
            clearOutputs();
            setSelectedFormat(value);
          }}
          // A compressed output saves the container itself, so its extension leads the warning.
          outputExtensions={
            isRaw
              ? null
              : [
                  ...getOutputExtensions([], format, { inputFileName: files[0]?.name }),
                  ...files.map((file) => getLiteralFileNameExtension(file.name)),
                ]
          }
          title={localizer.message("ui.apply.outputOptions.output")}
          woven={hasOutput}
        />
      ) : (
        <GhostSteps steps={[{ num: "2", title: localizer.message("ui.apply.outputOptions.output") }]} />
      )}
      {extractSelection && skipped.length ? (
        <Notice level="warn" onDismiss={() => setSkippedDismissed(true)}>
          {skippedNotice(localizer, extractSelection.file, skipped)}
        </Notice>
      ) : null}
      {error ? (
        <Notice level="error" onDismiss={clearErrors} onRetry={() => void run()}>
          {error}
        </Notice>
      ) : null}
      <ExtractSplitModal
        file={extractSession.splitPrompt}
        onCancel={extractSession.cancelSplitPrompt}
        onChoose={(file, splitBin) => void extractSession.extract(file, splitBin, extractSelection?.companions)}
      />
    </section>
  );
};

export { ConvertForm, type ConvertFormProps };
