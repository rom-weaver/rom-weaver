import { Download, FileArchive, Repeat } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { isPbpTrackSequence } from "../../lib/compression/pbp-input.ts";
import { type Disc, getDiscOrigin } from "../../lib/disc/disc-model.ts";
import { getFileNameWithoutExtension } from "../../lib/input/path-utils.ts";
import { sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { savesWithoutTap } from "../../platform/browser/browser-download.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { UseInApplyButton } from "../../public/react/send-files-button.tsx";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import { buildOutputCompressionPanel } from "../../public/react/components/ds/compress-panel.tsx";
import { buildDiscOptions, type DiscOptions, YoullGet } from "../../public/react/components/ds/disc-card.tsx";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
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
import { localizeGuides } from "../../public/react/workflow-guides.ts";
import { describeAgentSource, useAgentWorkflow } from "../agent/workflow-registry.ts";
import { getCompressFormats, getDefaultCompressFormat } from "../compress-service.ts";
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
import {
  type ExtractSession,
  getSingleExtractName,
  useConvertActivity,
  useConvertRuns,
  useRawDownload,
} from "../use-convert-runs.ts";
import { useConvertStaging, useWantedFormat } from "../use-convert-staging.ts";
import { useValidatedInputs } from "../use-validated-inputs.ts";
import { getContainerOutputExtensions, resolveOutputFormat, toRunProgress } from "./compress-form-state.ts";
import type { PendingArchive } from "./compress-archive-inputs.tsx";
import { TrimToXisoNotice } from "./compress-trim-notice.tsx";
import { ConvertFileCards, type StagedFile } from "./convert-file-cards.tsx";
import { CONVERT_PAGES, type ConvertPage } from "./convert-page.ts";
import { ConvertPatchNotice } from "./convert-patch-notice.tsx";
import {
  addReplacedFiles,
  describeReplacedCues,
  readDiscRunFiles,
  useConvertDisc,
  useLooseConvertFiles,
} from "./convert-disc.ts";

type ConvertFormProps = {
  /** True while the save converter shows; the form keeps its files. */
  hidden?: boolean;
  /** Offers the first files to the save converter. `true` means it took them. */
  onHandOver?: (files: File[]) => boolean;
  page?: ConvertPage;
  pageDrop?: PageFileDrop | null;
  onSessionChange?: (active: boolean) => void;
  /** Hands staged patches to Create, which can change their format. */
  onUseFilesInCreate?: (files: File[]) => void;
  /** Hands the staged files to Trim, which can write an XISO. */
  onUseFilesInTrim?: (files: File[]) => void;
  /** The container to select once the added files can make one; a manual choice cancels it. */
  requestedFormat?: string;
};

// Files that fail validation can still be archived.
const UNVALIDATED_FORMATS: ConvertFormat[] = ["zip", "7z"];

/** The missing-sheet notice says the requested format is not selected yet, so the fallback archive stands. */
const packedFormatRule = (sheetFor: string | null): typeof getDefaultCompressFormat =>
  sheetFor ? (_, { fallback }) => fallback : getDefaultCompressFormat;

/** Whether a disc has the complete MODE2/2352 CUE layout PBP accepts. */
const isPbpDisc = (disc: Disc<File>): boolean =>
  disc.sheetKind === "cue" && !disc.dreamcast && disc.missing.length === 0 && isPbpTrackSequence(disc.tracks);

/** A disc can also be written as `.bin/.cue`, and repacked whatever container it came in. */
const getDiscFormats = (formats: ConvertFormat[], source: string, discs: Disc<File>[]): ConvertFormat[] => {
  const offered = new Set<ConvertFormat>([RAW_OUTPUT, "zip", "7z", ...formats]);
  if (!/\.chd$/i.test(source)) offered.add("chd");
  if (!/\.pbp$/i.test(source) && discs.length >= 1 && discs.length <= 5 && discs.every(isPbpDisc)) offered.add("pbp");
  return [...offered];
};

const getRawOutputLabel = (files: File[], localizer: Localizer) =>
  isCiaPackage(files) ? "CCI" : localizer.message("ui.convert.raw");

const resolveConvertNames = (sourceName: string | undefined, outputName: string) => {
  const generatedName = getFileNameWithoutExtension(sourceName || "converted");
  const typedName = sanitizeTypedOutputName(outputName);
  return {
    fileName: outputName || generatedName,
    name: typedName || sanitizeTypedOutputName(generatedName) || generatedName,
    typedName,
  };
};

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
    packsAll: boolean;
    split: boolean;
    validated: Parameters<ReturnType<typeof useCompressRun>["run"]>[0]["validated"];
  },
  request: Parameters<ReturnType<typeof useDiscRun>["run"]>[0],
) => {
  const { disc, extracted, files, packsAll, split, validated } = inputs;
  const { format } = request;
  // CHD and PBP read a loose disc as it is, so the staging probe of it still holds.
  const rewritesNothing = packsAll && (format === "chd" || format === "pbp");
  if (!disc.discs.length || rewritesNothing) {
    // An earlier run's warnings do not apply.
    runs.discRun.cancel();
    await runs.compressRun.run({ ...request, files, validated });
    return;
  }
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
    packsAll: boolean;
    /** The archive the first file came from. Its files are named after it, not after whichever came first. */
    sourceName: string | undefined;
    /** The requested format that waits for a cue sheet. */
    sheetFor: string | null;
  },
) => {
  const { activeFormat, activeSettings, current, disc, files, mode, outputName, packsAll, sheetFor, sourceName } =
    request;
  // A BIN without its CUE is still a disc. `.bin/.cue` is offered and waits for the sheet.
  const hasDisc = !packsAll && (disc.discs.length > 0 || !!disc.binWithoutCue);
  const allowed = current?.formats ?? [];
  const { format, formats, source } = resolveOutputFormat({
    current,
    formats: hasDisc ? getDiscFormats(allowed, current?.source?.fileName ?? "", disc.discs) : allowed,
    getDefaultFormat: packsAll ? packedFormatRule(sheetFor) : getDefaultConvertFormat,
    mode,
    selectedFormat: activeFormat,
  });
  const isRaw = format === RAW_OUTPUT;
  const formatOptions = createOutputOptions(formats, source, {
    [RAW_OUTPUT]: hasDisc ? ".bin/.cue" : getRawOutputLabel(files, localizer),
  });
  const panel = isRaw ? null : buildCompressPanel(format, activeSettings, source);
  // A loose disc is named after its sheet, not whichever track was added first.
  const looseSheet = disc.container || packsAll ? undefined : disc.discs[0]?.sheet;
  // A raw extract is named after its source file, not an earlier loose file.
  const rawFile = isRaw ? selectConvertExtractSource(files)?.file : undefined;
  const nameFile = looseSheet ?? rawFile ?? files[0];
  const names = resolveConvertNames(sourceName ?? nameFile?.name, outputName);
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

// While a compression runs or its output stands, the format it ran with stays selected.
const getActiveFormat = (compressRun: CompressRun, runFormat: string, selectedFormat: string) =>
  compressRun.busy || compressRun.output ? runFormat : selectedFormat;

type DownloadMeta = { name: string; size: string };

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
  page,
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
  page: ConvertPage;
  panel: ReturnType<typeof buildCompressPanel> | null;
  progress: Parameters<typeof toRunProgress>[0];
  /** The chosen format cannot run yet, while the other settings stay editable. */
  runBlocked: boolean;
  saveStarted: boolean;
  staging: boolean;
}) => {
  const localizer = useUiLocalizer();
  const copy = CONVERT_PAGES[page];
  const RunIcon = page === "compress" ? FileArchive : Repeat;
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
            icon={hasOutput ? <Download aria-hidden="true" /> : <RunIcon aria-hidden="true" />}
            id={copy.runId}
            onClick={hasOutput ? onDownload : onRun}
            progress={busy || progress ? toRunProgress(progress, localizer.message(copy.running), onCancel) : undefined}
          >
            {localizer.message(savesWithoutTap() ? copy.runDownload : copy.run)}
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
  sheetFor,
  warnings,
}: {
  error: string;
  onDismissErrors: () => void;
  onDismissSkipped: () => void;
  onRetry: () => void;
  /** The extraction whose skipped files are named; null once that notice is dismissed. */
  selection: ExtractSelection | null;
  /** The requested format that waits for a cue sheet. */
  sheetFor: string | null;
  warnings: string[];
}) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {sheetFor ? (
        <Notice level="info">{localizer.message("ui.compress.addCueSheet", { format: sheetFor.toUpperCase() })}</Notice>
      ) : null}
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

/** Step 1: the drop zone and a card for each staged file. */
const ConvertInputStep = ({
  disabled,
  disc,
  files,
  heading,
  inputs,
  onChooseInside,
  onFiles,
  onRemove,
  page,
}: {
  disabled: boolean;
  disc: ReturnType<typeof useConvertDisc>;
  files: File[];
  heading: boolean;
  inputs: ReturnType<typeof useConvertStaging>;
  onChooseInside: (entry: StagedFile) => void;
  onFiles: (files: File[]) => void;
  onRemove: (files: File[]) => void;
  page: ConvertPage;
}) => {
  const localizer = useUiLocalizer();
  const { extraGuides, guide, hero } = CONVERT_PAGES[page];
  const { cancelOpening, pendingArchives, stagedFiles } = inputs;
  const isEmpty = !(stagedFiles.length || pendingArchives.length);
  return (
    <UnifiedDropZone
      addLabel={localizer.message("ui.drop.addFiles")}
      afterDropZone={
        isEmpty ? null : (
          <ConvertFileCards
            disabled={disabled}
            disc={disc}
            onCancelOpening={cancelOpening}
            onChooseInside={onChooseInside}
            onRemove={onRemove}
            pendingArchives={pendingArchives}
            stagedFiles={stagedFiles.filter(({ file }) => files.includes(file))}
          />
        )
      }
      big={isEmpty}
      disabled={disabled}
      extraGuides={localizeGuides(extraGuides, localizer.locale)}
      guide={guide}
      heading={heading}
      heroLabel={localizer.message(hero.drop)}
      heroLabelCoarse={localizer.message(hero.tap)}
      info={<p>{localizer.message(hero.info)}</p>}
      inputId={`${page}-input-picker`}
      lead={{ line1: hero.thesis, description: hero.description }}
      multiple
      onFiles={onFiles}
    />
  );
};

const describePendingArchive = ({ id, name, percent, phase, size }: PendingArchive) => ({
  id,
  name,
  percent,
  phase,
  size,
});

const describeAgentOutput = (compressed: PublicOutput | null, downloadMeta: DownloadMeta | undefined) => {
  if (compressed) return { id: compressed.path, fileName: compressed.fileName, size: compressed.size };
  return downloadMeta ? { fileName: downloadMeta.name } : null;
};

/** Compresses raw files or extracts compressed files in one step, on the Convert and Compress pages. */
const ConvertForm = ({
  hidden = false,
  onHandOver,
  onSessionChange,
  onUseFilesInCreate,
  onUseFilesInTrim,
  page = "convert",
  pageDrop,
  requestedFormat,
}: ConvertFormProps) => {
  const localizer = useUiLocalizer();
  const settings = useRomWeaverSettings();
  const copy = CONVERT_PAGES[page];
  const handledDropRef = useRef(0);
  const [runFormat, setRunFormat] = useState("");
  const [selectedFormat, setSelectedFormat] = useState("");
  const [outputName, setOutputName] = useState("");
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [extractSelection, setExtractSelection] = useState<ExtractSelection | null>(null);
  const [skippedDismissed, setSkippedDismissed] = useState(false);
  // A staged disc is unpacked at once, so its files wait for the run button.
  const [rawRequested, setRawRequested] = useState(false);
  const runs = useConvertRuns(localizer);
  const { busy, compressRun, clearErrors, disabled, discRun, downloadBusy, error, extractSession } = runs;
  const { isStopping, setInputError } = runs;
  const { busyDropNotice, refuseDrop } = useBusyDropNotice(busy);
  const { clearOutput: clearCompressOutput } = compressRun;
  const { reset: resetExtract } = extractSession;

  const clearOutputs = useCallback(() => {
    clearCompressOutput();
    resetExtract();
    setExtractSelection(null);
    setRawRequested(false);
  }, [clearCompressOutput, resetExtract]);

  const inputs = useConvertStaging({ clearOutputs, onError: setInputError, page });
  const { add: addFiles, opening, packsAll, pendingArchives, sourceName } = inputs;
  const { files, readyFiles, replaced } = useLooseConvertFiles(inputs.allFiles, packsAll);
  const inputInfo = useValidatedInputs(readyFiles, {
    getFormats: packsAll ? getCompressFormats : getConvertFormats,
    unvalidatedFormats: UNVALIDATED_FORMATS,
    onError: setInputError,
  });
  const staging = opening || (files.length > 0 && inputInfo?.files !== files);
  const current = inputInfo?.files === files ? inputInfo : null;
  const { setWantedFormat, sheetFor } = useWantedFormat({
    files,
    formats: opening ? undefined : current?.formats,
    onSelect: setSelectedFormat,
    requestedFormat,
  });
  const activeSettings = { ...settings, ...overrides };
  const activeFormat = getActiveFormat(compressRun, runFormat, selectedFormat);
  const { extract, split } = extractSession;
  const disc = useConvertDisc({
    extraction: extractSession,
    files,
    opening,
    packsAll,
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
    packsAll,
    sheetFor,
    sourceName,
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

  const isRunBlocked = disabled || staging || disc.missingTracks || needsCue;
  const canRun = !isRunBlocked && files.length > 0;

  const { autoSavedRef, downloadRaw } = useRawDownload({ extractSession, typedName, waitingForRun, zipFileName });

  /** Drop a run's output when an output setting changes. An unpacked disc stays. */
  const clearRunOutputs = () => {
    if (!disc.container) return clearOutputs();
    clearCompressOutput();
    setRawRequested(false);
    autoSavedRef.current = null;
  };

  const stageFiles = useCallback(
    (added: File[]) => {
      if (!added.length) return;
      if (downloadBusy) {
        setInputError(localizer.message("ui.extract.waitForDownload"));
        return;
      }
      if (busy && !isStopping()) {
        refuseDrop();
        return;
      }
      if (!files.length && onHandOver?.(added)) return;
      clearOutputs();
      clearErrors();
      addFiles(added);
    },
    [
      addFiles,
      busy,
      clearErrors,
      clearOutputs,
      downloadBusy,
      files.length,
      isStopping,
      localizer,
      onHandOver,
      refuseDrop,
      setInputError,
    ],
  );

  useEffect(() => {
    if (!pageDrop || pageDrop.id === handledDropRef.current) return;
    handledDropRef.current = pageDrop.id;
    if (pageDrop.requestedFormat && !disabled) setWantedFormat(pageDrop.requestedFormat);
    stageFiles(pageDrop.files);
    pageDrop.onConsumed?.();
  }, [disabled, pageDrop, setWantedFormat, stageFiles]);

  useEffect(() => {
    onSessionChange?.(files.length > 0 || opening || hasOutput);
  }, [files.length, hasOutput, onSessionChange, opening]);

  useConvertActivity(page, {
    busy,
    disabled,
    downloadBusy,
    failed: !!error,
    hasFiles: files.length > 0,
    hasOutput,
    staging,
  });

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
          packsAll,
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

  const download = () => (isRaw ? downloadRaw() : compressRun.download());

  const removeFiles = (removed: File[]) => {
    clearOutputs();
    clearErrors();
    inputs.remove(addReplacedFiles(removed, replaced));
  };

  useAgentWorkflow(page, {
    getState: () => ({
      sources: files.map(describeAgentSource),
      pendingArchives: pendingArchives.map(describePendingArchive),
      busy,
      downloadBusy,
      staging,
      progress,
      error: error || null,
      splitBinByTrack: split,
      options: { format, formats, outputName: name, overrides },
      output: describeAgentOutput(compressRun.output, downloadMeta),
    }),
    actions: {
      run: {
        description: copy.actions.run,
        enabled: canRun,
        execute: run,
      },
      download: {
        description: copy.actions.download,
        enabled: hasOutput && !disabled,
        execute: download,
      },
      cancel: {
        description: copy.actions.cancel,
        enabled: disabled || opening,
        execute: () => {
          runs.cancel();
          inputs.cancelAllOpening();
        },
      },
    },
  });

  return (
    <>
      <div hidden={hidden} id={`${page}-container`}>
        <ConvertInputStep
          disabled={disabled}
          disc={disc}
          files={files}
          heading={!hidden}
          inputs={inputs}
          onChooseInside={(entry) => {
            clearOutputs();
            clearErrors();
            inputs.chooseInside(entry);
          }}
          onFiles={stageFiles}
          onRemove={removeFiles}
          page={page}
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
            onCancel={runs.cancel}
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
              setWantedFormat(null);
              setSelectedFormat(value);
            }}
            onRun={() => void run()}
            outputs={getFinishedOutputs({ compressRun, extractOutputs, hasOutput })}
            page={page}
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
        <TrimToXisoNotice
          files={files}
          onUseFilesInTrim={onUseFilesInTrim}
          platform={current?.source?.metadata?.platform}
          sourceName={sourceName}
          staging={staging}
        />
        {busyDropNotice}
        <ConvertNotices
          error={error}
          onDismissErrors={clearErrors}
          onDismissSkipped={() => setSkippedDismissed(true)}
          onRetry={() => void run()}
          selection={skippedDismissed ? null : extractSelection}
          sheetFor={staging ? null : sheetFor}
          warnings={[...describeReplacedCues(localizer, replaced), ...extractSession.warnings, ...discRun.warnings]}
        />
        {inputs.selectionDialog}
      </div>
    </>
  );
};

export { ConvertForm, type ConvertFormProps };
