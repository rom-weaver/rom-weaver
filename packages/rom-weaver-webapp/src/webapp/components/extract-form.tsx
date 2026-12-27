import { Archive, Gamepad, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { getDiscOrigin, hasSplitChoice } from "../../lib/disc/disc-model.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { DiscCard, SplitBinField, SplitBinReadout } from "../../public/react/components/ds/disc-card.tsx";
import { Drawer } from "../../public/react/components/ds/drawer.tsx";
import { InlineProgress, Notice, RunButton } from "../../public/react/components/ds/feedback.tsx";
import { FinishedNote } from "../../public/react/components/ds/finished-note.tsx";
import { GhostSteps } from "../../public/react/components/ds/ghost-steps.tsx";
import { StepSection } from "../../public/react/components/ds/layout.tsx";
import { SelectionCheckList, type SelectionItem } from "../../public/react/components/ds/selection.tsx";
import { StartOverButton } from "../../public/react/components/ds/start-over.tsx";
import { UnifiedDropZone } from "../../public/react/components/ds/unified-drop-zone.tsx";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { useStagedFiles } from "../../public/react/staged-files.ts";
import { canTestOriginal, testOriginal } from "../../public/react/test-original.ts";
import { useBusyDropNotice } from "../../public/react/use-busy-drop-notice.tsx";
import { EXTRACT_FORMAT_GUIDES, localizeGuides, WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import { describeAgentSource, useAgentWorkflow } from "../agent/workflow-registry.ts";
import {
  isCdSheetWithTracks,
  isCiaFile,
  isDiscSheet,
  outputPath,
  percentText,
  selectExtractSource,
  skippedNotice,
  zipName,
} from "../extract-service.ts";
import { useExtractSession } from "../use-extract-session.ts";
import { CiaNotice, useCiaHandoff } from "./cia-handoff.tsx";

type ExtractFormProps = {
  /** Hands a CIA package, which is a ROM rather than an archive, to Convert. */
  onUseFilesInConvert?: (files: File[]) => void;
  pageDrop?: PageFileDrop | null;
};

const EXTRACT_ACTIVITY_KEY = "extract";

// The browser-storage path is the id because two archive entries can share one relative path.
const toSelectionItem = (output: PublicOutput): SelectionItem => {
  const path = outputPath(output);
  return {
    defaultSelected: true,
    id: output.path,
    name: path.split("/").join(" › "),
    selectable: true,
    sizeLabel: formatByteSize(output.size),
  };
};

const getExtractActivityState = ({
  busy,
  error,
  hasOutputs,
  hasSource,
}: {
  busy: boolean;
  error: string;
  hasOutputs: boolean;
  hasSource: boolean;
}) => {
  if (busy) return "running";
  if (error) return "failed";
  if (hasOutputs) return "done";
  return hasSource ? "ready" : "idle";
};

/** The extracted files: the pick list with its downloads, and the ZIP that a download wrote. */
const ExtractedFiles = ({
  onDownload,
  onDownloadZip,
  session,
  source,
}: {
  onDownload: (ids: string[]) => void;
  onDownloadZip: () => void;
  session: ReturnType<typeof useExtractSession>;
  source: File;
}) => {
  const localizer = useUiLocalizer();
  const { downloadBusy, outputs, writtenZip } = session;
  return (
    <>
      <p className="pdesc">{localizer.message("ui.extract.selectFiles")}</p>
      {isCdSheetWithTracks(source, outputs) ? <p className="pdesc">{localizer.message("ui.extract.cdHelp")}</p> : null}
      {session.zipProgress ? (
        <InlineProgress
          label={session.zipProgress.label}
          onCancel={session.cancelZip}
          percent={session.zipProgress.percent}
          value={percentText(session.zipProgress.percent)}
        />
      ) : null}
      <SelectionCheckList
        disabled={downloadBusy}
        items={outputs.map(toSelectionItem)}
        onSelectionChange={session.choose}
        onSubmit={onDownload}
        submitLabel={(count) => localizer.messageCount("ui.extract.downloadFiles", count)}
      />
      {outputs.some((output) => canTestOriginal(undefined, output.fileName)) ? (
        <button
          className="btn slim ghost test-original"
          onClick={() => void testOriginal(source)}
          title={localizer.message("ui.apply.testOriginal")}
          type="button"
        >
          <Gamepad aria-hidden="true" />
          {localizer.message("ui.file.test")}
        </button>
      ) : null}
      {writtenZip ? (
        <>
          <p className="pdesc">{localizer.message("ui.extract.zipReady", { name: zipName(source) })}</p>
          <RunButton
            disabled={downloadBusy}
            icon={<Archive aria-hidden="true" />}
            id="extract-download-zip"
            onClick={onDownloadZip}
          >
            {localizer.message("ui.extract.downloadZip", { name: zipName(source) })}
          </RunButton>
        </>
      ) : null}
      {session.savedName && !downloadBusy ? <FinishedNote fileName={session.savedName} saveStarted /> : null}
      <div className="support-prompt-slot" />
    </>
  );
};

/** Step 2: the running extraction, then its files and what can be done with them. */
const ExtractFilesStep = ({
  onDownload,
  onDownloadZip,
  onRetry,
  session,
  source,
}: {
  onDownload: (ids: string[]) => void;
  onDownloadZip: () => void;
  onRetry: () => void;
  session: ReturnType<typeof useExtractSession>;
  source: File;
}) => {
  const localizer = useUiLocalizer();
  const { busy, discs, downloadBusy, outputs, progress, split } = session;
  const missing = discs.some((disc) => disc.missing.length);
  const canRetry = !(busy || outputs.length || missing);
  const origin = getDiscOrigin(source.name);
  const totalBytes = outputs.reduce((sum, output) => sum + output.size, 0);
  return (
    <StepSection
      meta={
        outputs.length ? (
          <>
            <span className="rb mono">{localizer.messageCount("ui.extract.fileCount", outputs.length)}</span>
            <span className="rb mono">{formatByteSize(totalBytes)}</span>
          </>
        ) : undefined
      }
      num="2"
      title={localizer.message("ui.file.files")}
      woven={outputs.length > 0}
    >
      {progress ? (
        <InlineProgress
          label={progress.label}
          onCancel={session.cancelRun}
          percent={progress.percent}
          value={percentText(progress.percent)}
        />
      ) : null}
      {hasSplitChoice(discs) ? (
        <Drawer
          bodyClassName="optsbody"
          className="optsblock outopts"
          integrated
          label={localizer.message("ui.output.options")}
          readouts={<SplitBinReadout split={split && !missing} />}
        >
          <SplitBinField
            blocked={missing ? "tracks" : undefined}
            disabled={busy || downloadBusy}
            discs={discs}
            onChange={(next) => void session.setSplit(next)}
            origin={origin}
            split={split && !missing}
          />
        </Drawer>
      ) : null}
      {outputs.length ? (
        <ExtractedFiles onDownload={onDownload} onDownloadZip={onDownloadZip} session={session} source={source} />
      ) : null}
      {canRetry ? (
        <RunButton icon={<RotateCcw aria-hidden="true" />} onClick={onRetry}>
          {localizer.message("ui.extract.again")}
        </RunButton>
      ) : null}
      <StartOverButton disabled={downloadBusy || !!progress} show={outputs.length > 0 && !progress} />
    </StepSection>
  );
};

const ExtractForm = ({ onUseFilesInConvert, pageDrop }: ExtractFormProps) => {
  const localizer = useUiLocalizer();
  const [source, setSource] = useState<File | null>(null);
  const [companionFiles, setCompanionFiles] = useState<File[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const cia = useCiaHandoff(onUseFilesInConvert);
  const { setFile: setCiaFile } = cia;
  const session = useExtractSession(localizer);
  const {
    busy,
    discs,
    downloadBusy,
    error,
    extract,
    isStopping,
    outputs,
    progress,
    reset,
    setError,
    writtenZip,
  } = session;
  const { busyDropNotice, refuseDrop } = useBusyDropNotice(busy);
  const handledDropRef = useRef(0);

  const stageFiles = useCallback(
    (added: File[]) => {
      // Track files added after their sheet join it.
      const waiting = source && discs.some((disc) => disc.missing.length);
      const files = waiting && !added.some(isDiscSheet) ? [source, ...companionFiles, ...added] : added;
      const selection = selectExtractSource(files);
      if (!selection) return;
      if (downloadBusy) {
        setError(localizer.message("ui.extract.waitForDownload"));
        return;
      }
      if (busy && !isStopping()) {
        refuseDrop();
        return;
      }
      reset();
      setSkipped(selection.skipped);
      if (isCiaFile(selection.file)) {
        setCiaFile(selection.file);
        setSource(null);
        return;
      }
      setCiaFile(null);
      setSource(selection.file);
      setCompanionFiles(selection.companions);
      void extract(selection.file, selection.companions);
    },
    [
      busy,
      companionFiles,
      discs,
      downloadBusy,
      extract,
      isStopping,
      localizer,
      refuseDrop,
      reset,
      setCiaFile,
      setError,
      source,
    ],
  );

  useEffect(() => {
    if (!pageDrop || pageDrop.id === handledDropRef.current) return;
    handledDropRef.current = pageDrop.id;
    stageFiles(pageDrop.files);
    pageDrop.onConsumed?.();
  }, [pageDrop, stageFiles]);

  useEffect(() => {
    const state = getExtractActivityState({ busy, error, hasOutputs: outputs.length > 0, hasSource: !!source });
    setWorkbenchActivity(EXTRACT_ACTIVITY_KEY, { saving: downloadBusy && !busy, state });
  }, [busy, downloadBusy, error, outputs.length, source]);
  useEffect(() => () => setWorkbenchActivity(EXTRACT_ACTIVITY_KEY, { state: "idle" }), []);

  const download = (ids: string[]) => (source ? session.download(ids, { zip: zipName(source) }) : undefined);
  const downloadZip = () => (source ? session.downloadZip(zipName(source)) : undefined);

  const usedFile = source ?? cia.file;
  useStagedFiles(!!usedFile);
  const totalBytes = outputs.reduce((sum, output) => sum + output.size, 0);
  useAgentWorkflow("extract", {
    actions: {
      cancel: {
        description: "Cancel extraction or ZIP creation.",
        enabled: busy || downloadBusy,
        execute: session.cancel,
      },
      downloadAll: {
        description: "Download every extracted output, using a ZIP when needed.",
        enabled: outputs.length > 0 && !downloadBusy,
        execute: () => download(outputs.map((output) => output.path)),
      },
      downloadZip: {
        description: "Save the ZIP that downloadAll wrote, with a tap of its own, when the browser did not save it.",
        enabled: !!writtenZip && !downloadBusy,
        execute: () => downloadZip(),
      },
      retry: {
        description: "Extract the source again with the current BIN layout.",
        enabled: !!source && !busy && !downloadBusy,
        execute: () => (source ? extract(source, companionFiles) : undefined),
      },
    },
    getState: () => ({
      busy,
      downloadBusy,
      downloadProgress: session.zipProgress,
      error: error || cia.message || null,
      outputs: outputs.map((output) => ({
        fileName: output.fileName,
        id: output.path,
        relativePath: output.relativePath,
        size: output.size,
      })),
      progress,
      skippedFiles: skipped,
      source: describeAgentSource(source),
      splitBinByTrack: session.split,
      totalBytes,
      zipReady: !!writtenZip,
    }),
  });
  return (
    <section className="panel extract-tool" id="extract-container">
      <UnifiedDropZone
        addLabel={localizer.message("ui.extract.replaceFile")}
        big={!usedFile}
        disabled={busy || downloadBusy}
        extraGuides={localizeGuides(EXTRACT_FORMAT_GUIDES, localizer.locale)}
        guide={WORKFLOW_GUIDES.extract}
        heroLabel={localizer.message("ui.extract.drop")}
        heroLabelCoarse={localizer.message("ui.extract.tap")}
        info={<p>{localizer.message("ui.extract.local")}</p>}
        inputId="extract-input-picker"
        lead={{
          description: "ui.hero.extractDescription",
          line1: "ui.hero.extractThesis",
        }}
        multiple
        onFiles={stageFiles}
        title={localizer.message("ui.extract.archive")}
      />
      {discs.length && source ? (
        <div className="cards">
          {discs.map((disc) => (
            <DiscCard disc={disc} key={`${disc.name}-${disc.sheet.name}`} origin={getDiscOrigin(source.name)} />
          ))}
        </div>
      ) : null}
      {source ? (
        <ExtractFilesStep
          onDownload={(ids) => void download(ids)}
          onDownloadZip={() => void downloadZip()}
          onRetry={() => void extract(source, companionFiles)}
          session={session}
          source={source}
        />
      ) : (
        <GhostSteps steps={[{ num: "2", title: localizer.message("ui.file.files") }]} />
      )}
      <CiaNotice handoff={cia} />
      {busyDropNotice}
      {usedFile && skipped.length ? (
        <Notice level="warn" onDismiss={() => setSkipped([])}>
          {skippedNotice(localizer, usedFile, skipped)}
        </Notice>
      ) : null}
      {session.warnings.map((warning) => (
        <Notice key={warning} level="warn">
          {warning}
        </Notice>
      ))}
      {error ? (
        <Notice
          level="error"
          onDismiss={() => setError("")}
          onRetry={source ? () => void extract(source, companionFiles) : undefined}
        >
          {error}
        </Notice>
      ) : null}
    </section>
  );
};

export { ExtractForm, type ExtractFormProps };
