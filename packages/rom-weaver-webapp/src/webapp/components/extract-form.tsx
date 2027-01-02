import { Archive, Gamepad, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { getDiscOrigin, hasSplitChoice } from "../../lib/disc/disc-model.ts";
import { UseInApplyButton } from "../../public/react/send-files-button.tsx";
import { ResultCard } from "../../public/react/components/ds/result-actions.tsx";
import { DiscCard, SplitBinField, SplitBinReadout } from "../../public/react/components/ds/disc-card.tsx";
import { Drawer } from "../../public/react/components/ds/drawer.tsx";
import { GhostSteps } from "../../public/react/components/ds/ghost-steps.tsx";
import { InlineProgress, Notice, RunButton } from "../../public/react/components/ds/feedback.tsx";
import { StepSection } from "../../public/react/components/ds/layout.tsx";
import { FinishedNote } from "../../public/react/components/ds/finished-note.tsx";
import { StartOverButton } from "../../public/react/components/ds/start-over.tsx";
import { SelectionCheckList, type SelectionItem } from "../../public/react/components/ds/selection.tsx";
import { UnifiedDropZone } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { useBusyDropNotice } from "../../public/react/use-busy-drop-notice.tsx";
import { EXTRACT_FORMAT_GUIDES, localizeGuides, WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import { useStagedFiles } from "../../public/react/staged-files.ts";
import { getBaseFileName } from "../../lib/input/path-utils.ts";
import { canTestOriginal, testOriginal } from "../../public/react/test-original.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { describeAgentSource, useAgentWorkflow } from "../agent/workflow-registry.ts";
import {
  isCdSheetWithTracks,
  isCiaFile,
  outputPath,
  percentText,
  selectExtractSource,
  skippedNotice,
  zipName,
  isDiscSheet,
} from "../extract-service.ts";
import { useExtractSession } from "../use-extract-session.ts";
import { CiaNotice, useCiaHandoff } from "./cia-handoff.tsx";
import { getFormActivityState } from "./compress-form-state.ts";

type ExtractFormProps = {
  /** Hands a CIA package, which is a ROM rather than an archive, to Convert. */
  onUseFilesInConvert?: (files: File[]) => void;
  pageDrop?: PageFileDrop | null;
};

const EXTRACT_ACTIVITY_KEY = "extract";

/**
 * The files to open for `added`. When it holds a track that the waiting sheet names, it joins the sheet and its
 * earlier tracks, replacing those with the same name.
 */
const joinWaitingSheet = (request: {
  added: File[];
  companions: File[];
  discs: ReturnType<typeof useExtractSession>["discs"];
  source: File | null;
}): File[] => {
  const { added, companions, discs, source } = request;
  if (!source || added.some(isDiscSheet) || !discs.some((disc) => disc.missing.length)) return added;
  const trackName = (name: string) => getBaseFileName(name).toLowerCase();
  const referenced = new Set(discs.flatMap((disc) => disc.referenced.map(trackName)));
  if (!added.some((file) => referenced.has(trackName(file.name)))) return added;
  const addedNames = new Set(added.map((file) => trackName(file.name)));
  return [source, ...companions.filter((file) => !addedNames.has(trackName(file.name))), ...added];
};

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

/** The extracted files: the pick list with its downloads, and the ZIP a download wrote. */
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
          percent={session.zipProgress.percent}
          value={percentText(session.zipProgress.percent)}
          onCancel={session.cancelZip}
        />
      ) : null}
      <SelectionCheckList
        disabled={downloadBusy}
        items={outputs.map(toSelectionItem)}
        onSelectionChange={session.choose}
        onSubmit={onDownload}
        renderSubmit={(submit, selectedIds) => (
          <ResultCard
            action={
              <>
                {writtenZip ? (
                  <p className="pdesc">{localizer.message("ui.extract.zipReady", { name: zipName(source) })}</p>
                ) : null}
                {session.savedName && !downloadBusy ? <FinishedNote fileName={session.savedName} saveStarted /> : null}
                {submit}
                {writtenZip ? (
                  <RunButton
                    disabled={downloadBusy}
                    icon={<Archive aria-hidden="true" />}
                    id="extract-download-zip"
                    onClick={onDownloadZip}
                  >
                    {localizer.message("ui.extract.downloadZip", { name: zipName(source) })}
                  </RunButton>
                ) : null}
              </>
            }
            next={
              <UseInApplyButton
                disabled={downloadBusy}
                files={outputs.filter((output) => selectedIds.includes(output.path))}
              />
            }
            startOver={<StartOverButton disabled={downloadBusy || !!session.progress} show={!session.progress} />}
          />
        )}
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
    </>
  );
};

const FileTotals = ({ outputs }: { outputs: PublicOutput[] }) => {
  const localizer = useUiLocalizer();
  const totalBytes = outputs.reduce((sum, output) => sum + output.size, 0);
  return (
    <>
      <span className="rb mono">{localizer.messageCount("ui.extract.fileCount", outputs.length)}</span>
      <span className="rb mono">{formatByteSize(totalBytes)}</span>
    </>
  );
};

/** Offered when a run left no files, unless the disc still misses a track. */
const RetryExtraction = ({
  onRetry,
  session,
}: {
  onRetry: () => void;
  session: ReturnType<typeof useExtractSession>;
}) => {
  const localizer = useUiLocalizer();
  const { busy, discs, outputs } = session;
  if (busy || outputs.length || discs.some((disc) => disc.missing.length)) return null;
  return (
    <RunButton icon={<RotateCcw aria-hidden="true" />} onClick={onRetry}>
      {localizer.message("ui.extract.again")}
    </RunButton>
  );
};

/** The BIN layout switch of the extracted discs, blocked while one misses a track. */
const SplitBinDrawer = ({
  origin,
  session,
}: {
  origin: ReturnType<typeof getDiscOrigin>;
  session: ReturnType<typeof useExtractSession>;
}) => {
  const localizer = useUiLocalizer();
  const { busy, discs, downloadBusy, split } = session;
  const missing = discs.some((disc) => disc.missing.length);
  return (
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
  const { discs, outputs, progress } = session;
  const origin = getDiscOrigin(source.name);
  return (
    <StepSection
      meta={outputs.length ? <FileTotals outputs={outputs} /> : undefined}
      num="2"
      title={localizer.message("ui.file.files")}
      woven={outputs.length > 0}
    >
      {progress ? (
        <InlineProgress
          label={progress.label}
          percent={progress.percent}
          value={percentText(progress.percent)}
          onCancel={session.cancelRun}
        />
      ) : null}
      {hasSplitChoice(discs) ? <SplitBinDrawer origin={origin} session={session} /> : null}
      {outputs.length ? (
        <ExtractedFiles onDownload={onDownload} onDownloadZip={onDownloadZip} session={session} source={source} />
      ) : null}
      <RetryExtraction onRetry={onRetry} session={session} />
    </StepSection>
  );
};

const SkippedFilesNotice = ({
  file,
  onDismiss,
  skipped,
}: {
  file: File | null | undefined;
  onDismiss: () => void;
  skipped: string[];
}) => {
  const localizer = useUiLocalizer();
  if (!(file && skipped.length)) return null;
  return (
    <Notice level="warn" onDismiss={onDismiss}>
      {skippedNotice(localizer, file, skipped)}
    </Notice>
  );
};

const ExtractDiscCards = ({
  discs,
  source,
}: {
  discs: ReturnType<typeof useExtractSession>["discs"];
  source: File;
}) => (
  <div className="cards">
    {discs.map((disc) => (
      <DiscCard disc={disc} key={`${disc.name}-${disc.sheet.name}`} origin={getDiscOrigin(source.name)} />
    ))}
  </div>
);

const ExtractForm = ({ onUseFilesInConvert, pageDrop }: ExtractFormProps) => {
  const localizer = useUiLocalizer();
  const [source, setSource] = useState<File | null>(null);
  const [companionFiles, setCompanionFiles] = useState<File[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const cia = useCiaHandoff(onUseFilesInConvert);
  const { setFile: setCiaFile } = cia;
  const session = useExtractSession(localizer);
  const { busy, discs, downloadBusy, error, extract, isStopping, outputs, progress, reset, setError, writtenZip } =
    session;
  const { busyDropNotice, refuseDrop } = useBusyDropNotice(busy);
  const handledDropRef = useRef(0);

  const stageFiles = useCallback(
    (added: File[]) => {
      const selection = selectExtractSource(joinWaitingSheet({ added, companions: companionFiles, discs, source }));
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
    const state = getFormActivityState({
      busy,
      failed: !!error,
      hasFiles: !!source,
      hasOutput: outputs.length > 0,
      staging: false,
    });
    setWorkbenchActivity(EXTRACT_ACTIVITY_KEY, { saving: downloadBusy && !busy, state, tool: "extract" });
  }, [busy, downloadBusy, error, outputs.length, source]);
  useEffect(() => () => setWorkbenchActivity(EXTRACT_ACTIVITY_KEY, { state: "idle" }), []);

  const download = (ids: string[]) => (source ? session.download(ids, { zip: zipName(source) }) : undefined);
  const downloadZip = () => (source ? session.downloadZip(zipName(source)) : undefined);

  const usedFile = source ?? cia.file;
  useStagedFiles(!!usedFile);
  const totalBytes = outputs.reduce((sum, output) => sum + output.size, 0);
  useAgentWorkflow("extract", {
    getState: () => ({
      source: describeAgentSource(source),
      busy,
      downloadBusy,
      progress,
      downloadProgress: session.zipProgress,
      zipReady: !!writtenZip,
      error: error || cia.message || null,
      skippedFiles: skipped,
      splitBinByTrack: session.split,
      outputs: outputs.map((output) => ({
        id: output.path,
        fileName: output.fileName,
        relativePath: output.relativePath,
        size: output.size,
      })),
      totalBytes,
    }),
    actions: {
      retry: {
        description: "Extract the source again with the current BIN layout.",
        enabled: !!source && !busy && !downloadBusy,
        execute: () => (source ? extract(source, companionFiles) : undefined),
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
      cancel: {
        description: "Cancel extraction or ZIP creation.",
        enabled: busy || downloadBusy,
        execute: session.cancel,
      },
    },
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
          line1: "ui.hero.extractThesis",
          description: "ui.hero.extractDescription",
        }}
        multiple
        onFiles={stageFiles}
        title={localizer.message("ui.extract.archive")}
      />
      {discs.length && source ? <ExtractDiscCards discs={discs} source={source} /> : null}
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
      <SkippedFilesNotice file={usedFile} onDismiss={() => setSkipped([])} skipped={skipped} />
      {session.warnings.map((warning) => (
        <Notice key={warning} level="warn">
          {warning}
        </Notice>
      ))}
      {error ? (
        <Notice
          copyDetails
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
