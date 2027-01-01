import { Download, Repeat } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { isPbpTrackSequence } from "../../lib/compression/pbp-input.ts";
import { type Disc, getDiscOrigin } from "../../lib/disc/disc-model.ts";
import { getFileNameWithoutExtension } from "../../lib/input/path-utils.ts";
import { getLiteralFileNameExtension } from "../../lib/output/output-name-validation.ts";
import { sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { savesWithoutTap } from "../../platform/browser/browser-download.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { UseInApplyButton } from "../../public/react/send-files-button.tsx";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import { buildOutputCompressionPanel } from "../../public/react/components/ds/compress-panel.tsx";
import {
  buildDiscOptions,
  DiscCard,
  type DiscOptions,
  NoCueCard,
  YoullGet,
} from "../../public/react/components/ds/disc-card.tsx";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { FileCard } from "../../public/react/components/ds/file-card.tsx";
import { GhostSteps } from "../../public/react/components/ds/ghost-steps.tsx";
import { StartOverButton } from "../../public/react/components/ds/start-over.tsx";
import { UnifiedDropZone } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { OutputRunAction, WorkflowOutputStep } from "../../public/react/components/ds/workflow-output-step.tsx";
import { buildCompressPanel } from "../../public/react/compress-options.ts";
import { createOutputOptions } from "../../public/react/output-view-model.ts";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import {
  getDefaultCompressionMode,
  useRomWeaverSettings,
  useUiLocalizer,
} from "../../public/react/settings-context.tsx";
import { useBusyDropNotice } from "../../public/react/use-busy-drop-notice.tsx";
import { CONVERT_FORMAT_GUIDES, localizeGuides, WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";
import { describeAgentSource, useAgentWorkflow } from "../agent/workflow-registry.ts";
import {
  type ConvertFormat,
  getConvertFormats,
  getDefaultConvertFormat,
  isCiaPackage,
  RAW_OUTPUT,
  selectConvertExtractSource,
} from "../convert-service.ts";
import { type ExtractSelection, skippedNotice } from "../extract-service.ts";
import { useCompressRun } from "../use-compress-run.ts";
import { useDiscRun } from "../use-disc-run.ts";
import { useExtractSession } from "../use-extract-session.ts";
import { useValidatedInputs } from "../use-validated-inputs.ts";
import {
  getContainerOutputExtensions,
  getFormActivityState,
  resolveOutputFormat,
  toRunProgress,
} from "./compress-form-state.ts";
import { ConvertPatchNotice } from "./convert-patch-notice.tsx";
import {
  addReplacedFiles,
  describeReplacedCues,
  readDiscRunFiles,
  selectConvertDisc,
  useConvertDisc,
  useLooseConvertFiles,
} from "./convert-disc.ts";

type ConvertFormProps = {
  /** True while the save converter shows; the form keeps its files. */
  hidden?: boolean;
  /** Offers the first files to the save converter. `true` means it took them. */
  onHandOver?: (files: File[]) => boolean;
  pageDrop?: PageFileDrop | null;
  onSessionChange?: (active: boolean) => void;
  /** Hands staged patches to Create, which can change their format. */
  onUseFilesInCreate?: (files: File[]) => void;
};
type StagedFile = { file: File; id: number };

const ACTIVITY_KEY = "convert-form";
// Like Compress, Convert can archive files that fail validation.
const UNVALIDATED_FORMATS: ConvertFormat[] = ["zip", "7z"];

/** A custom name keeps the extracted file’s extension. */
const singleOutputName = (typedName: string, outputFileName: string): string => {
  if (!typedName) return outputFileName;
  const extension = getLiteralFileNameExtension(outputFileName);
  return extension ? `${typedName}.${extension}` : typedName;
};

/** Whether a disc has the complete MODE2/2352 CUE layout PBP accepts. */
const isPbpDisc = (disc: Disc<File>): boolean =>
  disc.sheetKind === "cue" && !disc.dreamcast && disc.missing.length === 0 && isPbpTrackSequence(disc.tracks);

/** The formats the staged files allow, with the chosen one or the default for them. */
/** A disc can also be written as `.bin/.cue`, and repacked whatever container it came in. */
const getDiscFormats = (formats: ConvertFormat[], source: string, discs: Disc<File>[]): ConvertFormat[] => {
  const offered = new Set<ConvertFormat>([RAW_OUTPUT, "zip", "7z", ...formats]);
  if (!/\.chd$/i.test(source)) offered.add("chd");
  if (!/\.pbp$/i.test(source) && discs.length >= 1 && discs.length <= 5 && discs.every(isPbpDisc)) offered.add("pbp");
  return [...offered];
};

const getRawOutputLabel = (files: File[], localizer: Localizer) =>
  isCiaPackage(files) ? "CCI" : localizer.message("ui.convert.raw");

const resolveConvertNames = (files: File[], isRaw: boolean, outputName: string) => {
  // A raw extract is named after its source file, not an earlier loose file.
  const nameFile = (isRaw ? selectConvertExtractSource(files)?.file : undefined) ?? files[0];
  const generatedName = getFileNameWithoutExtension(nameFile?.name || "converted");
  const typedName = sanitizeTypedOutputName(outputName);
  return {
    fileName: outputName || generatedName,
    name: typedName || sanitizeTypedOutputName(generatedName) || generatedName,
    typedName,
  };
};

/**
/**
 * A raw output extracts the first loose disc's sheet and tracks, else the compressed source. Null for a disc
 * in a container, which was extracted when it was staged.
 */
const selectRawSource = ({ container, discs }: ReturnType<typeof useConvertDisc>, files: File[]) => {
  if (container) return null;
  const [looseDisc] = discs;
  if (!looseDisc) return selectConvertExtractSource(files);
  const { files: companions, sheet: file } = looseDisc;
  const skipped = files.filter((other) => other !== file && !companions.includes(other)).map((other) => other.name);
  return { companions, file, skipped };
};

const runConvertCompression = async (
  runs: { compressRun: ReturnType<typeof useCompressRun>; discRun: ReturnType<typeof useDiscRun> },
  inputs: {
    disc: ReturnType<typeof useConvertDisc>;
    extracted: Parameters<typeof readDiscRunFiles>[0]["extracted"];
    files: File[];
    split: boolean;
    validated: Parameters<ReturnType<typeof useCompressRun>["run"]>[0]["validated"];
  },
  request: Parameters<ReturnType<typeof useDiscRun>["run"]>[0],
) => {
  const { disc, extracted, files, split, validated } = inputs;
  if (!disc.discs.length) {
    await runs.compressRun.run({ ...request, files, validated });
    return;
  }
  const { format } = request;
  await runs.discRun.run(request, (signal) =>
    readDiscRunFiles({ extracted, files, format, isContainer: !!disc.container, signal, split }),
  );
};

/** The output format, its choices, and the name the output step shows. */
const describeConvertOutput = (
  localizer: Localizer,
  request: {
    activeFormat: string;
    activeSettings: Parameters<typeof buildCompressPanel>[1];
    current: ReturnType<typeof useValidatedInputs<ConvertFormat>> | null;
    disc: ReturnType<typeof useConvertDisc>;
    files: File[];
    mode: ReturnType<typeof getDefaultCompressionMode>;
    outputName: string;
  },
) => {
  const { activeFormat, activeSettings, current, disc, files, mode, outputName } = request;
  // A BIN without its CUE is still a disc. `.bin/.cue` is offered and waits for the sheet.
  const hasDisc = disc.discs.length > 0 || !!disc.binWithoutCue;
  const allowed = current?.formats ?? [];
  const { format, formats, source } = resolveOutputFormat({
    current,
    formats: hasDisc ? getDiscFormats(allowed, current?.source?.fileName ?? "", disc.discs) : allowed,
    getDefaultFormat: getDefaultConvertFormat,
    mode,
    selectedFormat: activeFormat,
  });
  const isRaw = format === RAW_OUTPUT;
  const formatOptions = createOutputOptions(formats, source, {
    [RAW_OUTPUT]: hasDisc ? ".bin/.cue" : getRawOutputLabel(files, localizer),
  });
  const panel = isRaw ? null : buildCompressPanel(format, activeSettings, source);
  // A loose disc is named after its sheet, not whichever track was added first.
  const looseSheet = disc.container ? undefined : disc.discs[0]?.sheet;
  const names = resolveConvertNames(looseSheet ? [looseSheet] : files, isRaw, outputName);
  const needsCue = isRaw && !!disc.binWithoutCue;
  return { ...names, format, formatOptions, formats, isRaw, needsCue, panel };
};

type CompressRun = ReturnType<typeof useCompressRun>;

/** A disc is unpacked as soon as it is added, so its tracks count only once they are the result. */
const getFinishedOutputs = ({
  compressRun,
  extractOutputs,
  hasOutput,
}: {
  compressRun: CompressRun;
  extractOutputs: PublicOutput[];
  hasOutput: boolean;
}): PublicOutput[] => {
  if (compressRun.output) return [compressRun.output];
  return hasOutput ? extractOutputs : [];
};

const describeConvertRun = (request: {
  compressRun: CompressRun;
  container: ReturnType<typeof useConvertDisc>["container"];
  extractRun: ReturnType<typeof describeExtractRun>;
  isRaw: boolean;
  rawRequested: boolean;
}) => {
  const { compressRun, container, extractRun, isRaw, rawRequested } = request;
  const waitingForRun = !!container && !rawRequested;
  if (!isRaw) return { ...describeCompressRun(compressRun), waitingForRun };
  if (!waitingForRun) return { ...extractRun, waitingForRun };
  return { ...extractRun, downloadMeta: undefined, hasOutput: false, waitingForRun };
};

const buildConvertDiscOptions = (
  localizer: Localizer,
  { binWithoutCue, container, discs, missingTracks }: ReturnType<typeof useConvertDisc>,
  output: Pick<Parameters<typeof buildDiscOptions>[1], "disabled" | "format" | "onChange" | "outputName" | "split">,
) => {
  const writesLooseDisc = output.format === RAW_OUTPUT && !container;
  return buildDiscOptions(localizer, {
    ...output,
    alwaysWritten: writesLooseDisc,
    binWithoutCue,
    // A raw output converts only the first loose disc. All of them stay while one still misses a track.
    discs: writesLooseDisc && !missingTracks ? discs.slice(0, 1) : discs,
    origin: container ? getDiscOrigin(container.file.name) : undefined,
  });
};
type ExtractSession = ReturnType<typeof useExtractSession>;

// While a compression runs or its output stands, the format it ran with stays selected.
const getActiveFormat = (compressRun: CompressRun, runFormat: string, selectedFormat: string) =>
  compressRun.busy || compressRun.output ? runFormat : selectedFormat;

type DownloadMeta = { name: string; size: string };

/** A lone extracted file downloads under its own name. Several have none here and download as one ZIP. */
const getSingleExtractName = (outputs: ExtractSession["outputs"], typedName: string) => {
  const [single] = outputs;
  return single && outputs.length === 1 ? singleOutputName(typedName, single.fileName) : undefined;
};

const describeRawDownload = (
  outputs: ExtractSession["outputs"],
  typedName: string,
  zipFileName: string,
): DownloadMeta | undefined => {
  if (!outputs.length) return undefined;
  const size = formatByteSize(outputs.reduce((sum, output) => sum + output.size, 0));
  return { name: getSingleExtractName(outputs, typedName) ?? zipFileName, size };
};

/** The output and progress of the compression run, used when the format is not raw. */
const describeCompressRun = ({ output, progress, saveStarted }: CompressRun) => ({
  downloadMeta: output ? { name: output.fileName, size: formatByteSize(output.size) } : undefined,
  hasOutput: !!output,
  progress,
  saveStarted,
});

const describeExtractRun = (session: ExtractSession, typedName: string, zipFileName: string) => ({
  downloadMeta: describeRawDownload(session.outputs, typedName, zipFileName),
  hasOutput: session.outputs.length > 0,
  progress: session.progress || session.zipProgress,
  saveStarted: !!session.savedName,
});

/** Step 2: the output's name, format and options. Also holds the run and download button. */
const ConvertOutputStep = ({
  busy,
  disabled,
  downloadMeta,
  discOptions,
  fileName,
  files,
  format,
  formatOptions,
  hasOutput,
  onCancel,
  onDownload,
  onFieldChange,
  onFileNameChange,
  onFormatChange,
  onRun,
  outputs,
  panel,
  progress,
  runBlocked,
  saveStarted,
  staging,
}: {
  busy: boolean;
  disabled: boolean;
  /** The split switch and the files a disc run writes. */
  discOptions: DiscOptions;
  downloadMeta: DownloadMeta | undefined;
  fileName: string;
  files: File[];
  format: ConvertFormat;
  formatOptions: ReturnType<typeof createOutputOptions>;
  hasOutput: boolean;
  onCancel: () => void;
  onDownload: () => void;
  onFieldChange: (changes: Record<string, string>) => void;
  onFileNameChange: (value: string) => void;
  onFormatChange: (value: string) => void;
  onRun: () => void;
  outputs: readonly PublicOutput[];
  panel: ReturnType<typeof buildCompressPanel> | null;
  progress: Parameters<typeof toRunProgress>[0];
  /** The chosen format cannot run yet, while the other settings stay editable. */
  runBlocked: boolean;
  saveStarted: boolean;
  staging: boolean;
}) => {
  const localizer = useUiLocalizer();
  const totalSize = files.reduce((sum, file) => sum + file.size, 0);
  return (
    <WorkflowOutputStep
      action={
        <>
          <YoullGet rows={discOptions.rows} />
          <OutputRunAction
            disabled={disabled || staging || runBlocked}
            download={downloadMeta}
            finished={downloadMeta ? { fileName: downloadMeta.name, saveStarted } : undefined}
            icon={hasOutput ? <Download aria-hidden="true" /> : <Repeat aria-hidden="true" />}
            id="convert-run"
            onClick={hasOutput ? onDownload : onRun}
            progress={
              busy || progress ? toRunProgress(progress, localizer.message("ui.convert.running"), onCancel) : undefined
            }
          >
            {localizer.message(savesWithoutTap() ? "ui.convert.runDownload" : "ui.convert.run")}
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
      fileName={fileName}
      fileNameLabel={localizer.message("ui.apply.outputFilename")}
      format={format}
      formatOptions={formatOptions}
      formatPending={staging}
      meta={<span className="rb mono">{formatByteSize(totalSize)}</span>}
      num="2"
      onFileNameChange={onFileNameChange}
      onFormatChange={onFormatChange}
      outputExtensions={format === RAW_OUTPUT ? null : getContainerOutputExtensions(files, format)}
      next={<UseInApplyButton disabled={disabled || staging} files={outputs} />}
      startOver={<StartOverButton disabled={disabled || staging} show={hasOutput} />}
      title={localizer.message("ui.apply.outputOptions.output")}
      woven={hasOutput}
    />
  );
};

const ConvertNotices = ({
  error,
  onDismissErrors,
  onDismissSkipped,
  onRetry,
  selection,
  warnings,
}: {
  error: string;
  onDismissErrors: () => void;
  onDismissSkipped: () => void;
  onRetry: () => void;
  /** The extraction whose skipped files are named; null once that notice is dismissed. */
  selection: ExtractSelection | null;
  warnings: string[];
}) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {selection?.skipped.length ? (
        <Notice level="warn" onDismiss={onDismissSkipped}>
          {skippedNotice(localizer, selection.file, selection.skipped)}
        </Notice>
      ) : null}
      {warnings.map((warning) => (
        <Notice key={warning} level="warn">
          {warning}
        </Notice>
      ))}
      {error ? (
        <Notice copyDetails level="error" onDismiss={onDismissErrors} onRetry={onRetry}>
          {error}
        </Notice>
      ) : null}
    </>
  );
};

/** A card per disc, then one per file no disc card shows. */
const ConvertFileCards = ({
  disabled,
  disc,
  onRemove,
  stagedFiles,
}: {
  disabled: boolean;
  disc: ReturnType<typeof useConvertDisc>;
  onRemove: (files: File[]) => void;
  stagedFiles: StagedFile[];
}) => {
  const localizer = useUiLocalizer();
  const { binWithoutCue, container, discs } = disc;
  const isShownOnDiscCard = (file: File) =>
    container
      ? file === container.file || container.companions.includes(file)
      : discs.some((entry) => entry.sheet === file || entry.files.includes(file));
  return (
    <div className="cards compress-files">
      {discs.map((entry) => (
        <DiscCard
          disc={entry}
          key={entry.sheet.name}
          onRemove={disabled ? undefined : () => onRemove(container ? [container.file] : [entry.sheet, ...entry.files])}
          origin={container ? getDiscOrigin(container.file.name) : undefined}
        />
      ))}
      {binWithoutCue ? (
        <NoCueCard file={binWithoutCue} />
      ) : (
        stagedFiles
          .filter(({ file }) => !isShownOnDiscCard(file))
          .map(({ file, id }) => (
            <FileCard
              key={id}
              meta={<span className="fsize mono">{formatByteSize(file.size)}</span>}
              name={<span className="nm mono">{file.name}</span>}
              onRemove={disabled ? undefined : () => onRemove([file])}
              removeLabel={localizer.message("ui.compress.removeFile", { name: file.name })}
            />
          ))
      )}
    </div>
  );
};

/** Convert compresses raw files or extracts compressed files in one step. */
const ConvertForm = ({
  hidden = false,
  onHandOver,
  onSessionChange,
  onUseFilesInCreate,
  pageDrop,
}: ConvertFormProps) => {
  const localizer = useUiLocalizer();
  const settings = useRomWeaverSettings();
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const allFiles = useMemo(() => stagedFiles.map((entry) => entry.file), [stagedFiles]);
  const { files, readyFiles, replaced } = useLooseConvertFiles(allFiles);
  const nextFileId = useRef(0);
  const handledDropRef = useRef(0);
  const [validationError, setValidationError] = useState("");
  const inputInfo = useValidatedInputs(readyFiles, {
    getFormats: getConvertFormats,
    unvalidatedFormats: UNVALIDATED_FORMATS,
    onError: setValidationError,
  });
  const [runFormat, setRunFormat] = useState("");
  const [selectedFormat, setSelectedFormat] = useState("");
  const [outputName, setOutputName] = useState("");
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [extractSelection, setExtractSelection] = useState<ExtractSelection | null>(null);
  const [skippedDismissed, setSkippedDismissed] = useState(false);
  // A staged disc is unpacked at once, so its files wait for the run button.
  const [rawRequested, setRawRequested] = useState(false);
  const compressRun = useCompressRun(localizer);
  const extractSession = useExtractSession(localizer, selectConvertDisc);
  const discRun = useDiscRun(compressRun);

  const busy = compressRun.busy || extractSession.busy || discRun.preparing;
  const downloadBusy = compressRun.downloadBusy || extractSession.downloadBusy;
  const disabled = busy || downloadBusy;
  const { busyDropNotice, refuseDrop } = useBusyDropNotice(busy);
  const staging = files.length > 0 && inputInfo?.files !== files;
  const current = inputInfo?.files === files ? inputInfo : null;
  const activeSettings = { ...settings, ...overrides };
  const activeFormat = getActiveFormat(compressRun, runFormat, selectedFormat);
  const { extract, split } = extractSession;
  const disc = useConvertDisc({
    extraction: extractSession,
    files,
    validated: current?.validated ?? null,
  });
  const output = describeConvertOutput(localizer, {
    activeFormat,
    activeSettings,
    current,
    disc,
    files,
    mode: getDefaultCompressionMode(settings),
    outputName,
  });
  const { format, fileName, formatOptions, formats, isRaw, name, needsCue, panel, typedName } = output;
  const extractOutputs = extractSession.outputs;
  const zipFileName = `${name}.zip`;
  const extractRun = describeExtractRun(extractSession, typedName, zipFileName);
  const { downloadMeta, hasOutput, progress, saveStarted, waitingForRun } = describeConvertRun({
    compressRun,
    container: disc.container,
    extractRun,
    isRaw,
    rawRequested,
  });
  const error = validationError || compressRun.error || extractSession.error;

  const { clearOutput: clearCompressOutput, isStopping: isCompressStopping, setError: setCompressError } = compressRun;
  const { isStopping: isExtractStopping, reset: resetExtract, setError: setExtractError } = extractSession;
  const { cancel: cancelDisc, isStopping: isDiscStopping } = discRun;

  const isRunBlocked = disabled || staging || disc.missingTracks || needsCue;
  const canRun = !isRunBlocked && files.length > 0;

  const autoSavedRef = useRef<typeof extractOutputs | null>(null);

  const clearOutputs = useCallback(() => {
    clearCompressOutput();
    resetExtract();
    setExtractSelection(null);
    setRawRequested(false);
  }, [clearCompressOutput, resetExtract]);

  /** Drop a run's output when an output setting changes. An unpacked disc stays. */
  const clearRunOutputs = () => {
    if (!disc.container) return clearOutputs();
    clearCompressOutput();
    setRawRequested(false);
    autoSavedRef.current = null;
  };

  const clearErrors = useCallback(() => {
    setValidationError("");
    setCompressError("");
    setExtractError("");
  }, [setCompressError, setExtractError]);

  const stageFiles = useCallback(
    (added: File[]) => {
      if (!added.length) return;
      if (downloadBusy) {
        setValidationError(localizer.message("ui.extract.waitForDownload"));
        return;
      }
      if (busy && !(isCompressStopping() || isExtractStopping() || isDiscStopping())) {
        refuseDrop();
        return;
      }
      if (!files.length && onHandOver?.(added)) return;
      clearOutputs();
      clearErrors();
      setStagedFiles((previous) => [...previous, ...added.map((file) => ({ file, id: ++nextFileId.current }))]);
    },
    [
      busy,
      clearErrors,
      clearOutputs,
      downloadBusy,
      files.length,
      isCompressStopping,
      isDiscStopping,
      isExtractStopping,
      localizer,
      onHandOver,
      refuseDrop,
    ],
  );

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
    const state = getFormActivityState({
      busy: disabled,
      failed: !!error,
      hasFiles: files.length > 0,
      hasOutput,
      staging,
    });
    setWorkbenchActivity(ACTIVITY_KEY, { saving: downloadBusy && !busy, state, tool: "convert" });
  }, [busy, disabled, downloadBusy, error, files.length, hasOutput, staging]);

  useEffect(() => () => setWorkbenchActivity(ACTIVITY_KEY, { state: "idle" }), []);

  const run = async () => {
    if (!canRun) return;
    clearErrors();
    if (format !== RAW_OUTPUT) {
      setRunFormat(format);
      await runConvertCompression(
        { compressRun, discRun },
        {
          disc,
          extracted: { outputs: extractSession.outputs, source: extractSession.sourceOutputs },
          files,
          split,
          validated: current?.validated ?? undefined,
        },
        { format, outputName: name, settings: activeSettings },
      );
      return;
    }
    compressRun.clearOutput();
    setRawRequested(true);
    const selection = selectRawSource(disc, files);
    if (!selection) return;
    setExtractSelection(selection);
    setSkippedDismissed(false);
    await extract(selection.file, selection.companions);
  };

  const changeSplit = (next: boolean) => {
    clearRunOutputs();
    void extractSession.setSplit(next);
  };

  const discOptions = buildConvertDiscOptions(localizer, disc, {
    disabled,
    format,
    onChange: changeSplit,
    outputName: name,
    split,
  });

  const downloadRaw = async (interactive = true) => {
    if (extractSession.writtenZip) {
      await extractSession.downloadZip(zipFileName);
      return;
    }
    await extractSession.download(
      extractOutputs.map((output) => output.path),
      { single: getSingleExtractName(extractOutputs, typedName), zip: zipFileName },
      interactive,
    );
  };

  // Like a compressed output, an extracted one downloads as soon as it is ready. The effect also
  // covers a run that waited for the track-layout question.
  const downloadRawRef = useRef(downloadRaw);
  downloadRawRef.current = downloadRaw;
  useEffect(() => {
    if (extractSession.busy || !extractOutputs.length || autoSavedRef.current === extractOutputs) return;
    if (waitingForRun) return;
    autoSavedRef.current = extractOutputs;
    void downloadRawRef.current(false);
  }, [extractOutputs, extractSession.busy, waitingForRun]);

  const download = () => (isRaw ? downloadRaw() : compressRun.download());

  const cancel = () => {
    cancelDisc();
    compressRun.cancel();
    extractSession.cancel();
  };

  const removeFiles = (removed: File[]) => {
    clearOutputs();
    clearErrors();
    const gone = addReplacedFiles(removed, replaced);
    setStagedFiles((previous) => previous.filter((entry) => !gone.includes(entry.file)));
  };

  useAgentWorkflow("convert", {
    getState: () => ({
      sources: files.map(describeAgentSource),
      busy,
      downloadBusy,
      staging,
      progress,
      error: error || null,
      splitBinByTrack: split,
      options: { format, formats, outputName: name, overrides },
      output: downloadMeta ? { fileName: downloadMeta.name } : null,
    }),
    actions: {
      run: {
        description: "Convert the staged files to the selected format in one step.",
        enabled: canRun,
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

  return (
    <>
      <div hidden={hidden} id="convert-container">
        <UnifiedDropZone
          addLabel={localizer.message("ui.drop.addFiles")}
          afterDropZone={
            stagedFiles.length ? (
              <ConvertFileCards
                disabled={disabled}
                disc={disc}
                onRemove={removeFiles}
                stagedFiles={stagedFiles.filter(({ file }) => files.includes(file))}
              />
            ) : null
          }
          big={!files.length}
          disabled={disabled}
          extraGuides={localizeGuides(
            [WORKFLOW_GUIDES.compress, WORKFLOW_GUIDES.extract, ...CONVERT_FORMAT_GUIDES],
            localizer.locale,
          )}
          guide={WORKFLOW_GUIDES.convert}
          heading={!hidden}
          heroLabel={localizer.message("ui.convert.drop")}
          heroLabelCoarse={localizer.message("ui.convert.tap")}
          info={<p>{localizer.message("ui.convert.local")}</p>}
          inputId="convert-input-picker"
          lead={{ line1: "ui.hero.convertThesis", description: "ui.hero.convertDescription" }}
          multiple
          onFiles={stageFiles}
        />
        {files.length ? (
          <ConvertOutputStep
            busy={busy}
            disabled={disabled || disc.missingTracks}
            discOptions={discOptions}
            downloadMeta={downloadMeta}
            fileName={fileName}
            files={files}
            format={format}
            formatOptions={formatOptions}
            hasOutput={hasOutput}
            onCancel={cancel}
            onDownload={() => void download()}
            onFieldChange={(changes) => {
              clearRunOutputs();
              setOverrides((previous) => ({ ...previous, ...changes }));
            }}
            onFileNameChange={(value) => {
              clearRunOutputs();
              setOutputName(value);
            }}
            onFormatChange={(value) => {
              clearRunOutputs();
              setSelectedFormat(value);
            }}
            onRun={() => void run()}
            outputs={getFinishedOutputs({ compressRun, extractOutputs, hasOutput })}
            runBlocked={needsCue}
            panel={panel}
            progress={progress}
            saveStarted={saveStarted}
            staging={staging}
          />
        ) : (
          <GhostSteps steps={[{ num: "2", title: localizer.message("ui.apply.outputOptions.output") }]} />
        )}
        <ConvertPatchNotice files={files} onUseFilesInCreate={disabled ? undefined : onUseFilesInCreate} />
        {busyDropNotice}
        <ConvertNotices
          error={error}
          onDismissErrors={clearErrors}
          onDismissSkipped={() => setSkippedDismissed(true)}
          onRetry={() => void run()}
          selection={skippedDismissed ? null : extractSelection}
          warnings={[...describeReplacedCues(localizer, replaced), ...extractSession.warnings, ...discRun.warnings]}
        />
      </div>
    </>
  );
};

export { ConvertForm };
