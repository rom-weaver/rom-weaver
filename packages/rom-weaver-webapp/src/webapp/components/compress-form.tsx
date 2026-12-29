import { canTestOriginal, testOriginal } from "../../public/react/test-original.ts";
import { Download, FileArchive } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { layOutDiscFiles } from "../../lib/disc/disc-rewrite.ts";
import type { Disc } from "../../lib/disc/disc-model.ts";
import { getFileNameWithoutExtension } from "../../lib/input/path-utils.ts";
import { sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import { describeAgentSource, useAgentWorkflow } from "../agent/workflow-registry.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { buildOutputCompressionPanel } from "../../public/react/components/ds/compress-panel.tsx";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { buildDiscOptions, DiscCard, type DiscOptions, YoullGet } from "../../public/react/components/ds/disc-card.tsx";
import { FileCard } from "../../public/react/components/ds/file-card.tsx";
import { StageStatus, stageBarValue } from "../../public/react/components/ds/staging-meta.tsx";
import { GhostSteps } from "../../public/react/components/ds/ghost-steps.tsx";
import { UnifiedDropZone } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { useBusyDropNotice } from "../../public/react/use-busy-drop-notice.tsx";
import { COMPRESS_FORMAT_GUIDES, localizeGuides, WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";
import { OutputRunAction, WorkflowOutputStep } from "../../public/react/components/ds/workflow-output-step.tsx";
import { StartOverButton } from "../../public/react/components/ds/start-over.tsx";
import { buildCompressPanel } from "../../public/react/compress-options.ts";
import { createOutputOptions } from "../../public/react/output-view-model.ts";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import {
  allowsDefaultCompressionSpecial,
  getDefaultCompressionMode,
  useRomWeaverSettings,
  useUiLocalizer,
} from "../../public/react/settings-context.tsx";
import {
  getCompressFormats,
  getDefaultCompressFormat,
  isOpenableCompressInput,
  loadBrowserRuntime,
} from "../compress-service.ts";
import { useCompressRun } from "../use-compress-run.ts";
import { useDiscRun } from "../use-disc-run.ts";
import { useFormDiscs } from "../use-form-discs.ts";
import { useValidatedInputs } from "../use-validated-inputs.ts";
import { useCompressArchiveInputs } from "./compress-archive-inputs.tsx";
import {
  getContainerOutputExtensions,
  getFallbackArchiveFormat,
  getFormActivityState,
  toRunProgress,
} from "./compress-form-state.ts";
import { TrimToXisoNotice } from "./compress-trim-notice.tsx";

type CompressFormProps = {
  pageDrop?: PageFileDrop | null;
  onSessionChange?: (active: boolean) => void;
  /** The container to select once the added files can make one; a manual choice cancels it. */
  requestedFormat?: string;
  /** Hands the staged files to the Trim page; Compress cannot write an XISO, Trim can. */
  onUseFilesInTrim?: (files: File[]) => void;
};
type CompressionFormat = ReturnType<typeof getCompressFormats>[number];
const UNVALIDATED_FORMATS: CompressionFormat[] = ["zip", "7z"];
const BIN_NAME = /\.bin$/i;
const SHEET_NAME = /\.(?:cue|gdi)$/i;

// A lone track names no sheet, so the disc layout is unknown until its cue or gdi arrives.
const isMissingSheet = (files: File[]) =>
  files.some((file) => BIN_NAME.test(file.name)) && !files.some((file) => SHEET_NAME.test(file.name));

type StagedCompressFile = { file: File; id: number; sourceName?: string };

// The formats the staged files allow, with the chosen one or the preferred default. The preferred format
// needs the validated files; until they are read, the fallback archive stands.
const resolveCompressFormat = (
  current: ReturnType<typeof useValidatedInputs<CompressionFormat>> | null,
  selectedFormat: string,
  mode: ReturnType<typeof getDefaultCompressionMode>,
) => {
  const formats = current?.formats ?? [];
  const fallback = getFallbackArchiveFormat(mode);
  const defaultFormat = current?.validated
    ? getDefaultCompressFormat(current.validated, { allowSpecial: allowsDefaultCompressionSpecial(mode), fallback })
    : fallback;
  return {
    format: formats.find((value) => value === selectedFormat) || defaultFormat,
    formats,
    source: current?.source ?? null,
  };
};

const isOnDiscCard = (disc: Disc<File>, file: File) => disc.sheet === file || disc.files.includes(file);

/** The staged files, then the archives that are still opening. */
const CompressFileCards = ({
  disabled,
  discs,
  onCancelOpening,
  onRemove,
  pendingArchives,
  stagedFiles,
}: {
  disabled: boolean;
  discs: Disc<File>[];
  onCancelOpening: (id: number) => void;
  onRemove: (id: number) => void;
  pendingArchives: ReturnType<typeof useCompressArchiveInputs>["pending"];
  stagedFiles: StagedCompressFile[];
}) => {
  const localizer = useUiLocalizer();
  return (
    <div className="cards compress-files">
      {discs.map((disc) => (
        <DiscCard
          disc={disc}
          key={disc.sheet.name}
          onRemove={
            disabled
              ? undefined
              : () => {
                  for (const { file, id } of stagedFiles) if (isOnDiscCard(disc, file)) onRemove(id);
                }
          }
        />
      ))}
      {stagedFiles
        .filter(({ file }) => !discs.some((disc) => isOnDiscCard(disc, file)))
        .map(({ file, id }) => (
          <FileCard
            key={id}
            meta={<span className="fsize mono">{formatByteSize(file.size)}</span>}
            name={<span className="nm mono">{file.name}</span>}
            {...(canTestOriginal(undefined, file.name)
              ? { onTest: () => void testOriginal(file), testLabel: localizer.message("ui.apply.testOriginal") }
              : {})}
            onRemove={disabled ? undefined : () => onRemove(id)}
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
                label={localizer.message(archive.phase === "reading" ? "ui.compress.reading" : "ui.compress.opening")}
                percent={archive.percent}
              />
            </>
          }
          name={<span className="nm mono">{archive.name}</span>}
          onRemove={() => onCancelOpening(archive.id)}
          removeLabel={localizer.message("ui.compress.removeFile", { name: archive.name })}
          stageBar={stageBarValue(true, archive.percent)}
        />
      ))}
    </div>
  );
};

/** Step 2: the output's name, format and options, with the button that runs and then downloads. */
const CompressOutputStep = ({
  compressRun,
  discRun,
  discOptions,
  files,
  format,
  formatOptions,
  name,
  onFieldChange,
  onFileNameChange,
  onFormatChange,
  onRun,
  panel,
  staging,
}: {
  compressRun: ReturnType<typeof useCompressRun>;
  discRun: ReturnType<typeof useDiscRun>;
  discOptions: DiscOptions;
  files: File[];
  format: CompressionFormat;
  formatOptions: ReturnType<typeof createOutputOptions>;
  name: string;
  onFieldChange: (changes: Record<string, string>) => void;
  onFileNameChange: (value: string) => void;
  onFormatChange: (value: string) => void;
  onRun: () => void;
  panel: ReturnType<typeof buildCompressPanel>;
  staging: boolean;
}) => {
  const localizer = useUiLocalizer();
  const { download, downloadBusy, output, progress, saveStarted } = compressRun;
  // Writing a disc in the chosen BIN layout is the first part of the run.
  const busy = compressRun.busy || discRun.preparing;
  const cancel = () => {
    discRun.cancel();
    compressRun.cancel();
  };
  const disabled = busy || downloadBusy;
  const totalSize = files.reduce((sum, file) => sum + file.size, 0);
  return (
    <WorkflowOutputStep
      action={
        <>
          <YoullGet rows={discOptions.rows} />
          <OutputRunAction
            disabled={disabled || staging}
            download={output ? { name: output.fileName, size: formatByteSize(output.size) } : undefined}
            finished={output ? { fileName: output.fileName, saveStarted } : undefined}
            icon={output ? <Download aria-hidden="true" /> : <FileArchive aria-hidden="true" />}
            onClick={() => (output ? void download() : onRun())}
            progress={busy ? toRunProgress(progress, localizer.message("ui.compress.running"), cancel) : undefined}
          >
            {localizer.message("ui.compress.run")}
          </OutputRunAction>
        </>
      }
      compress={buildOutputCompressionPanel({
        disabled,
        extraChildren: discOptions.field,
        readouts: discOptions.readout,
        fields: panel?.fields,
        note: panel?.note,
        onFieldChange: (key, value, updates) => onFieldChange(updates || { [key]: value }),
      })}
      disabled={disabled || staging}
      fileName={name}
      fileNameLabel={localizer.message("ui.apply.outputFilename")}
      format={format}
      outputExtensions={getContainerOutputExtensions(files, format)}
      formatOptions={formatOptions}
      meta={<span className="rb mono">{formatByteSize(totalSize)}</span>}
      num="2"
      onFileNameChange={onFileNameChange}
      onFormatChange={onFormatChange}
      secondary={<StartOverButton disabled={disabled} show={!!output} />}
      title={localizer.message("ui.apply.outputOptions.output")}
      woven={!!output}
    />
  );
};

const CompressNotices = ({
  error,
  needsSheet,
  onDismissError,
  onRetry,
  staging,
  wantedFormat,
  warnings,
}: {
  error: string;
  needsSheet: boolean;
  onDismissError: () => void;
  onRetry: () => void;
  staging: boolean;
  wantedFormat: string | null;
  warnings: string[];
}) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {wantedFormat && needsSheet && !staging ? (
        <Notice level="info">
          {localizer.message("ui.compress.addCueSheet", { format: wantedFormat.toUpperCase() })}
        </Notice>
      ) : null}
      {warnings.map((warning) => (
        <Notice key={warning} level="warn">
          {warning}
        </Notice>
      ))}
      {error ? (
        <Notice level="error" onDismiss={onDismissError} onRetry={onRetry}>
          {error}
        </Notice>
      ) : null}
    </>
  );
};

/** The name the output field shows, and the one a run writes under. */
const resolveCompressNames = (sourceName: string | undefined, outputName: string) => {
  const generatedName = getFileNameWithoutExtension(sourceName || "archive");
  const name = outputName || generatedName;
  return { name, runName: sanitizeTypedOutputName(name) || generatedName };
};

/** Compress the staged files, writing any disc in the chosen BIN layout first. CHD reads a disc as it is. */
const runCompression = async (
  runs: { compressRun: ReturnType<typeof useCompressRun>; discRun: ReturnType<typeof useDiscRun> },
  inputs: {
    discs: Disc<File>[];
    files: File[];
    split: boolean;
    inputInfo: ReturnType<typeof useValidatedInputs> | null;
  },
  request: Parameters<ReturnType<typeof useDiscRun>["run"]>[0],
) => {
  const { discs, files, inputInfo, split } = inputs;
  if (!discs.length || request.format === "chd" || request.format === "pbp") {
    // No disc is rewritten, so an earlier run's warnings do not apply.
    runs.discRun.cancel();
    await runs.compressRun.run({ ...request, files, validated: inputInfo?.validated ?? undefined });
    return;
  }
  await runs.discRun.run(request, async (signal) => {
    const { compression } = await loadBrowserRuntime();
    return layOutDiscFiles(files, split, compression, { signal });
  });
};

const CompressForm = ({ pageDrop, onSessionChange, onUseFilesInTrim, requestedFormat }: CompressFormProps) => {
  const localizer = useUiLocalizer();
  const settings = useRomWeaverSettings();
  const [stagedFiles, setStagedFiles] = useState<StagedCompressFile[]>([]);
  const files = useMemo(() => stagedFiles.map((entry) => entry.file), [stagedFiles]);
  const nextFileId = useRef(0);
  const [selectedFormat, setSelectedFormat] = useState<string>("");
  const [wantedFormat, setWantedFormat] = useState<string | null>(requestedFormat ?? null);
  const [outputName, setOutputName] = useState("");
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const compressRun = useCompressRun(localizer);
  const discRun = useDiscRun(compressRun);
  const { isStopping: isDiscStopping } = discRun;
  const discs = useFormDiscs(files);
  const [split, setSplit] = useState(false);
  const { busy, clearOutput, download, downloadBusy, error, isStopping, output, progress, setError } = compressRun;
  // Writing a disc in the chosen BIN layout is the first part of the run.
  const running = busy || discRun.preparing;
  const { busyDropNotice, refuseDrop } = useBusyDropNotice(running);
  const inputInfo = useValidatedInputs(files, {
    getFormats: getCompressFormats,
    unvalidatedFormats: UNVALIDATED_FORMATS,
    onError: setError,
  });
  const handledDropRef = useRef(0);
  const nextId = useCallback(() => ++nextFileId.current, []);
  const addStaged = useCallback((entries: StagedCompressFile[]) => {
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
  const disabled = busy || downloadBusy || discRun.preparing;
  const canRun = !(disabled || staging) && files.length > 0;
  const activeSettings = { ...settings, ...overrides };
  const current = inputInfo?.files === files ? inputInfo : null;
  const { format, formats, source } = resolveCompressFormat(
    current,
    selectedFormat,
    getDefaultCompressionMode(settings),
  );
  const formatOptions = createOutputOptions(formats, source);
  const panel = buildCompressPanel(format, activeSettings, source);
  // Entries from an opened archive are named after the archive rather than whichever entry came first.
  const { name, runName } = resolveCompressNames(stagedFiles[0]?.sourceName || files[0]?.name, outputName);

  const needsSheet = isMissingSheet(files);

  const stageFiles = useCallback(
    (added: File[]) => {
      if (!added.length) return;
      if (downloadBusy) {
        setError(localizer.message("ui.extract.waitForDownload"));
        return;
      }
      if (running && !(isStopping() || isDiscStopping())) {
        refuseDrop();
        return;
      }
      clearOutput();
      setError("");
      addStaged(added.filter((file) => !isOpenableCompressInput(file)).map((file) => ({ file, id: nextId() })));
      for (const file of added.filter(isOpenableCompressInput)) void openArchive(file);
    },
    [
      addStaged,
      clearOutput,
      downloadBusy,
      isDiscStopping,
      isStopping,
      localizer,
      nextId,
      openArchive,
      refuseDrop,
      running,
      setError,
    ],
  );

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
    const state = getFormActivityState({
      busy: busy || discRun.preparing || downloadBusy,
      failed: !!error,
      hasFiles: files.length > 0,
      hasOutput: !!output,
      staging,
    });
    setWorkbenchActivity("compress-form", { saving: downloadBusy && !busy, state });
  }, [busy, discRun.preparing, downloadBusy, error, files.length, output, staging]);

  useEffect(() => () => setWorkbenchActivity("compress-form", { state: "idle" }), []);

  const removeStagedFile = (id: number) => {
    clearOutput();
    setError("");
    releaseArchiveEntry(id);
    setStagedFiles((previous) => previous.filter((entry) => entry.id !== id));
  };

  const run = async () => {
    if (!canRun) return;
    const request = {
      format,
      outputName: runName,
      settings: activeSettings,
    };
    await runCompression({ compressRun, discRun }, { discs, files, split, inputInfo }, request);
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
        enabled: canRun,
        execute: run,
      },
      download: {
        description: "Download the compressed output.",
        enabled: !!output && !disabled,
        execute: download,
      },
      cancel: {
        description: "Cancel the active compression or archive opening.",
        enabled: busy || discRun.preparing || opening,
        execute: () => {
          discRun.cancel();
          if (busy) compressRun.cancel();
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
            <CompressFileCards
              disabled={disabled}
              discs={discs}
              onCancelOpening={cancelOpening}
              onRemove={removeStagedFile}
              pendingArchives={pendingArchives}
              stagedFiles={stagedFiles}
            />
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
        <CompressOutputStep
          compressRun={compressRun}
          discRun={discRun}
          discOptions={buildDiscOptions(localizer, {
            disabled,
            discs,
            format,
            onChange: (next) => {
              clearOutput();
              setSplit(next);
            },
            outputName: runName,
            split,
          })}
          files={files}
          format={format}
          formatOptions={formatOptions}
          name={name}
          onFieldChange={(changes) => {
            clearOutput();
            setOverrides((previous) => ({ ...previous, ...changes }));
          }}
          onFileNameChange={(value) => {
            clearOutput();
            setOutputName(value);
          }}
          onFormatChange={(value) => {
            clearOutput();
            setWantedFormat(null);
            setSelectedFormat(value);
          }}
          onRun={() => void run()}
          panel={panel}
          staging={staging}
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
      {busyDropNotice}
      <CompressNotices
        error={error}
        needsSheet={needsSheet}
        onDismissError={() => setError("")}
        onRetry={() => void run()}
        staging={staging}
        wantedFormat={wantedFormat}
        warnings={discRun.warnings}
      />
      {selectionDialog}
    </section>
  );
};

export { CompressForm, type CompressFormProps };
