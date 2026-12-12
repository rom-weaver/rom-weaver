import { Archive, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { GhostSteps } from "../../public/react/components/ds/ghost-steps.tsx";
import { InlineProgress, Notice, RunButton } from "../../public/react/components/ds/feedback.tsx";
import { StepSection } from "../../public/react/components/ds/layout.tsx";
import { Modal } from "../../public/react/components/ds/modal.tsx";
import { releaseLargeEntries } from "../../public/react/emulator-session-store.ts";
import { SelectionCheckList, type SelectionItem, SelectionTree } from "../../public/react/components/ds/selection.tsx";
import { UnifiedDropZone } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { EXTRACT_FORMAT_GUIDES, WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import type { ProgressEvent, PublicOutput } from "../../types/workflow-runtime-types.ts";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { getEngineError } from "../../lib/errors.ts";
import { describeAgentSource, useAgentWorkflow } from "../agent/workflow-registry.ts";
import { useKeptZip } from "../use-kept-zip.ts";

type ExtractFormProps = { pageDrop?: PageFileDrop | null };
type ProgressState = { label: string; percent: number | null };

const EXTRACT_ACTIVITY_KEY = "extract";

// Extract opens one archive per run, so extra files are named instead of silently dropped.
const skippedNotice = (used: File, skipped: string[]): string =>
  `Extract opens one archive per run: only ${used.name} was used; ${skipped.join(", ")} ${skipped.length === 1 ? "was" : "were"} skipped.`;
const outputPath = (output: PublicOutput): string => output.relativePath || output.fileName;
const isChd = (file: File): boolean => /\.chd$/i.test(file.name);
const isNfsPart = (file: File): boolean => /^hif_\d{6}\.nfs$/i.test(file.name);
const isNfsKey = (file: File): boolean => /^htk\.bin$/i.test(file.name);
// FAT32 split WBFS sets continue `game.wbfs` in `game.wbf1`, `game.wbf2`, ...; the reader finds them beside the first part.
const wbfsStem = (file: File): string | undefined => /^(.+)\.wbf(?:s|\d+)$/i.exec(file.name)?.[1]?.toLowerCase();
const isWbfsContinuation = (file: File, stem: string): boolean =>
  /\.wbf\d+$/i.test(file.name) && wbfsStem(file) === stem;
const binCount = (entries: { filename: string }[]): number =>
  entries.filter((entry) => /\.bin$/i.test(entry.filename)).length;
const isCdSheetWithTracks = (source: File, outputs: PublicOutput[]): boolean =>
  isChd(source) &&
  outputs.some((output) => /\.cue$/i.test(output.fileName)) &&
  outputs.some((output) => /\.bin$/i.test(output.fileName));
const zipName = (file: File): string => `${file.name.replace(/\.[^.]+$/, "") || "extracted"}.zip`;
const wbfsSizeMessage = (file: File, actual: number, expected: number): string =>
  actual < expected
    ? `${file.name} is shorter than its WBFS header says. If it is split, add it together with every .wbf1, .wbf2, ... part; otherwise the file is incomplete.`
    : `${file.name} and its parts are longer than its WBFS header says. Remove any .wbf part that does not belong to this set.`;
// The runtime names the file by its internal storage path, so the engine's coded failures get a message that
// names the user's file. A WBFS size mismatch carries the sizes of the last (split-aware) attempt.
const errorMessage = (cause: unknown, file?: File): string => {
  const message = cause instanceof Error ? cause.message : String(cause);
  if (!file) return message;
  const engine = getEngineError(cause);
  if (engine?.code === "extract.no_container")
    return `${file.name} is not an archive or disc image that Extract can open.`;
  const { actual, expected } = engine?.fields ?? {};
  if (engine?.code === "wbfs.size_mismatch" && typeof actual === "number" && typeof expected === "number")
    return wbfsSizeMessage(file, actual, expected);
  return message;
};

// Runtime labels are log text, so the form shows its own label and takes only the percent. An event
// without a percent keeps the last one for the same label, so the bar does not flicker to indeterminate.
const nextProgress = (previous: ProgressState | null, label: string, percent?: number | null): ProgressState => {
  if (typeof percent === "number") return { label, percent };
  return { label, percent: previous?.label === label ? previous.percent : null };
};

// The ZIP holds the chosen outputs in list order. The same choice gives the same key.
const choiceKey = (outputs: PublicOutput[], ids: string[]): string =>
  JSON.stringify(outputs.filter((output) => ids.includes(output.path)).map((output) => output.path));

// A ZIP written for other choices is stale. It stays hidden until the choices match again.
const useWrittenZip = (keptZip: PublicOutput | null, outputs: PublicOutput[]) => {
  const [selectedKey, setSelectedKey] = useState("");
  const [keptZipKey, setKeptZipKey] = useState("");
  return {
    /** Records the current choice and returns its key. */
    choose: (ids: string[]) => {
      const key = choiceKey(outputs, ids);
      setSelectedKey(key);
      return key;
    },
    keepFor: setKeptZipKey,
    writtenZip: keptZip && keptZipKey === selectedKey ? keptZip : null,
  };
};

const percentText = (percent: number | null): string => (percent === null ? "" : `${Math.round(percent)}%`);

const isNestedExtract = (event: ProgressEvent): boolean =>
  typeof event.details === "object" &&
  event.details !== null &&
  "runtimeStage" in event.details &&
  event.details.runtimeStage === "nested-extract";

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

const ExtractForm = ({ pageDrop }: ExtractFormProps) => {
  const localizer = useUiLocalizer();
  const [source, setSource] = useState<File | null>(null);
  const [companionFiles, setCompanionFiles] = useState<File[]>([]);
  const [outputs, setOutputs] = useState<PublicOutput[]>([]);
  const [busy, setBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const [zipProgress, setZipProgress] = useState<ProgressState | null>(null);
  const [splitPrompt, setSplitPrompt] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [skipped, setSkipped] = useState<string[]>([]);
  const outputRef = useRef<PublicOutput[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const { disposeZip, keptZip, saveKeptZip, writeZip, zipAbortRef } = useKeptZip();
  const { choose, keepFor, writtenZip } = useWrittenZip(keptZip, outputs);
  const handledDropRef = useRef(0);
  const runIdRef = useRef(0);

  const clearOutputs = useCallback(() => {
    disposeZip();
    const old = outputRef.current;
    outputRef.current = [];
    setOutputs([]);
    void Promise.all(old.map((output) => output.dispose()));
  }, [disposeZip]);

  const extract = useCallback(
    async (file: File, splitBin: boolean, companions: File[] = []) => {
      const runId = ++runIdRef.current;
      const abort = new AbortController();
      abortRef.current = abort;
      clearOutputs();
      setSplitPrompt(null);
      // Extract publishes no running state, so it closes a paused disc-sized Test game itself.
      releaseLargeEntries({ announce: true });
      setBusy(true);
      setError("");
      const label = `Extracting ${file.name}…`;
      const nestedLabel = `Checking for archives inside ${file.name}…`;
      setProgress({ label, percent: null });
      try {
        const { browserRuntime } = await import("../../platform/browser/workflow-runtime.ts");
        const result = await browserRuntime.compression.extract?.({
          source: file,
          ...(companions.length ? { companionFiles: companions } : {}),
          entries: [],
          extractAll: true,
          options: {
            chdSplitBin: splitBin,
            signal: abort.signal,
            onProgress: (event) => {
              if (runId !== runIdRef.current) return;
              const nested = isNestedExtract(event);
              setProgress((previous) => nextProgress(previous, nested ? nestedLabel : label, event.percent));
            },
          },
        });
        if (!result) throw new Error("Extraction is not available in this browser.");
        if (runId !== runIdRef.current) {
          await Promise.all(result.outputs.map((output) => output.dispose()));
          return;
        }
        outputRef.current = result.outputs;
        setOutputs(result.outputs);
      } catch (cause) {
        if (!abort.signal.aborted && runId === runIdRef.current) setError(errorMessage(cause, file));
      } finally {
        if (runId === runIdRef.current) {
          abortRef.current = null;
          setBusy(false);
          setProgress(null);
        }
      }
    },
    [clearOutputs],
  );

  // A multi-track CD CHD can extract as one BIN or as one BIN per track, so ask before extracting it.
  const startExtract = useCallback(
    async (file: File, companions: File[] = []) => {
      if (!isChd(file)) {
        await extract(file, false, companions);
        return;
      }
      const runId = ++runIdRef.current;
      const abort = new AbortController();
      abortRef.current = abort;
      releaseLargeEntries({ announce: true });
      setBusy(true);
      setError("");
      setProgress({ label: `Reading the tracks in ${file.name}…`, percent: null });
      let askSplit = false;
      try {
        const { browserRuntime } = await import("../../platform/browser/workflow-runtime.ts");
        const probe = browserRuntime.compression.probe;
        if (!probe) throw new Error("Reading files is not available in this browser.");
        const normal = await probe({ source: file, options: { signal: abort.signal } });
        const split = await probe({ source: file, options: { chdSplitBin: true, signal: abort.signal } });
        if (runId !== runIdRef.current) return;
        askSplit = binCount(split.entries) > 1 && binCount(split.entries) > binCount(normal.entries);
      } catch (cause) {
        if (!abort.signal.aborted && runId === runIdRef.current) setError(errorMessage(cause, file));
        return;
      } finally {
        if (runId === runIdRef.current) {
          abortRef.current = null;
          setBusy(false);
          setProgress(null);
        }
      }
      if (askSplit) setSplitPrompt(file);
      else await extract(file, false);
    },
    [extract],
  );

  const stageFiles = useCallback(
    (files: File[]) => {
      const first = files[0];
      const nfs =
        first && (isNfsPart(first) || isNfsKey(first))
          ? files.find((file) => /^hif_000000\.nfs$/i.test(file.name))
          : undefined;
      // A first part from a set without its .wbfs falls back to any .wbfs in the selection.
      const firstStem = first && wbfsStem(first);
      const wbfs = firstStem
        ? (files.find((file) => file.name.toLowerCase() === `${firstStem}.wbfs`) ??
          files.find((file) => /\.wbfs$/i.test(file.name)))
        : undefined;
      const stem = wbfs && wbfsStem(wbfs);
      const file = nfs || wbfs || first;
      if (!file) return;
      let companions: File[] = [];
      if (isNfsPart(file))
        companions = files.filter((entry) => entry !== file && (isNfsPart(entry) || isNfsKey(entry)));
      else if (wbfs && stem) companions = files.filter((entry) => isWbfsContinuation(entry, stem));
      if (downloadBusy) {
        setError("Wait for the download to finish, then add the file again.");
        return;
      }
      runIdRef.current += 1;
      abortRef.current?.abort();
      clearOutputs();
      setSplitPrompt(null);
      setProgress(null);
      setSource(file);
      setCompanionFiles(companions);
      setSkipped(files.filter((extra) => extra !== file && !companions.includes(extra)).map((extra) => extra.name));
      void startExtract(file, companions);
    },
    [clearOutputs, downloadBusy, startExtract],
  );

  useEffect(() => {
    if (!pageDrop || pageDrop.id === handledDropRef.current) return;
    handledDropRef.current = pageDrop.id;
    stageFiles(pageDrop.files);
    pageDrop.onConsumed?.();
  }, [pageDrop, stageFiles]);

  // A staged source reports as ready, so a hidden tab does not reload over it. Runs and outputs follow
  // the source, which stays until the form is removed.
  useEffect(() => {
    setWorkbenchActivity(EXTRACT_ACTIVITY_KEY, { state: source ? "ready" : "idle" });
    return () => setWorkbenchActivity(EXTRACT_ACTIVITY_KEY, { state: "idle" });
  }, [source]);

  useEffect(
    () => () => {
      runIdRef.current += 1;
      abortRef.current?.abort();
      void Promise.all(outputRef.current.map((output) => output.dispose()));
    },
    [],
  );

  const cancelSplitPrompt = () => {
    setSplitPrompt(null);
    setError("Extraction cancelled. Choose Extract again to pick a track layout.");
  };

  // One file downloads as itself; several download together as one uncompressed ZIP.
  // The ZIP's write also saves it, not interactively. `downloadZip` is the tap that saves it again (#1893).
  const download = async (ids: string[]) => {
    if (!source || downloadBusy) return;
    const chosen = outputs.filter((output) => ids.includes(output.path));
    if (!chosen.length) return;
    const key = choose(ids);
    setDownloadBusy(true);
    setError("");
    try {
      const [single] = chosen;
      if (chosen.length === 1 && single) {
        await single.saveAs({ fileName: single.fileName, interactive: true });
        return;
      }
      const label = `Creating ${zipName(source)}…`;
      setZipProgress({ label, percent: null });
      await writeZip({
        fileName: zipName(source),
        onKept: () => keepFor(key),
        write: async (signal) => {
          const { browserRuntime } = await import("../../platform/browser/workflow-runtime.ts");
          const result = await browserRuntime.compression.create?.({
            entries: chosen.map((output) => ({ filePath: output.path, filename: outputPath(output) })),
            format: "zip",
            options: {
              onProgress: (event) => {
                if (!signal.aborted) setZipProgress((previous) => nextProgress(previous, label, event.percent));
              },
              outputName: zipName(source),
              preservePaths: true,
              signal,
              zipCodec: "store",
            },
          });
          if (!result) throw new Error("ZIP downloads are not available in this browser.");
          const archive = "output" in result ? result.output : result;
          if (!archive) throw new Error("The ZIP file was not created.");
          setZipProgress(null);
          return archive;
        },
      });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setZipProgress(null);
      setDownloadBusy(false);
    }
  };

  const downloadZip = async () => {
    if (!(source && writtenZip) || downloadBusy) return;
    setDownloadBusy(true);
    setError("");
    try {
      await saveKeptZip(writtenZip, zipName(source));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setDownloadBusy(false);
    }
  };

  const canRetry = !(busy || outputs.length || splitPrompt);
  const totalBytes = outputs.reduce((sum, output) => sum + output.size, 0);
  useAgentWorkflow("extract", {
    getState: () => ({
      source: describeAgentSource(source),
      busy,
      downloadBusy,
      progress,
      downloadProgress: zipProgress,
      zipReady: !!writtenZip,
      error: error || null,
      skippedFiles: skipped,
      splitChoiceRequired: !!splitPrompt,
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
        description: "Extract the source again with the current track-layout flow.",
        enabled: !!source && !busy && !downloadBusy && !splitPrompt,
        execute: () => (source ? startExtract(source, companionFiles) : undefined),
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
        execute: () => {
          abortRef.current?.abort();
          zipAbortRef.current?.abort();
        },
      },
    },
  });
  return (
    <section className="panel extract-tool" id="extract-container">
      <UnifiedDropZone
        addLabel="Replace the file"
        big={!source}
        disabled={busy || downloadBusy}
        extraGuides={EXTRACT_FORMAT_GUIDES}
        guide={WORKFLOW_GUIDES.extract}
        heroLabel="Drop an archive or disc image to extract it"
        heroLabelCoarse="Tap to add an archive or disc image"
        info={
          <p>
            For NFS, select the hif_*.nfs parts and htk.bin together. For a split WBFS, select the .wbfs and every
            .wbf1, .wbf2, ... part together.
          </p>
        }
        inputId="extract-input-picker"
        lead={{
          line1: "ui.hero.extractThesis",
          description: "ui.hero.extractDescription",
        }}
        multiple
        onFiles={stageFiles}
        title="Archive"
      />
      {source ? (
        <StepSection
          meta={
            outputs.length ? (
              <>
                <span className="rb mono">{outputs.length === 1 ? "1 file" : `${outputs.length} files`}</span>
                <span className="rb mono">{formatByteSize(totalBytes)}</span>
              </>
            ) : undefined
          }
          num="2"
          title="Files"
          woven={outputs.length > 0}
        >
          {progress ? (
            <InlineProgress
              label={progress.label}
              percent={progress.percent}
              value={percentText(progress.percent)}
              onCancel={() => abortRef.current?.abort()}
            />
          ) : null}
          {outputs.length ? (
            <>
              <p className="pdesc">
                Select the files to download. Several files download together as one ZIP. The files stay in this browser
                until you add another file or leave this page.
              </p>
              {isCdSheetWithTracks(source, outputs) ? (
                <p className="pdesc">{localizer.message("ui.extract.cdHelp")}</p>
              ) : null}
              {zipProgress ? (
                <InlineProgress
                  label={zipProgress.label}
                  percent={zipProgress.percent}
                  value={percentText(zipProgress.percent)}
                  onCancel={() => zipAbortRef.current?.abort()}
                />
              ) : null}
              <SelectionCheckList
                disabled={downloadBusy}
                items={outputs.map(toSelectionItem)}
                onSelectionChange={choose}
                onSubmit={(ids) => void download(ids)}
                submitLabel={(count) => (count === 1 ? "Download 1 file" : `Download ${count} files as ZIP`)}
              />
              {writtenZip ? (
                <>
                  <p className="pdesc">{`${zipName(source)} is ready. If it did not download, select the download button.`}</p>
                  <RunButton
                    disabled={downloadBusy}
                    icon={<Archive aria-hidden="true" />}
                    id="extract-download-zip"
                    onClick={() => void downloadZip()}
                  >
                    {`Download ${zipName(source)}`}
                  </RunButton>
                </>
              ) : null}
            </>
          ) : null}
          {canRetry ? (
            <RunButton
              icon={<RotateCcw aria-hidden="true" />}
              onClick={() => void startExtract(source, companionFiles)}
            >
              Extract again
            </RunButton>
          ) : null}
        </StepSection>
      ) : (
        <GhostSteps steps={[{ num: "2", title: "Files" }]} />
      )}
      {source && skipped.length ? (
        <Notice level="warn" onDismiss={() => setSkipped([])}>
          {skippedNotice(source, skipped)}
        </Notice>
      ) : null}
      {error ? (
        <Notice
          level="error"
          onDismiss={() => setError("")}
          onRetry={source ? () => void startExtract(source, companionFiles) : undefined}
        >
          {error}
        </Notice>
      ) : null}
      <Modal
        onClose={cancelSplitPrompt}
        open={!!splitPrompt}
        subtitle="This CHD holds a CD with more than one track. Choose how to write the tracks."
        title={splitPrompt?.name}
        variant="select-modal"
      >
        <SelectionTree
          items={[
            { id: "merged", name: "One BIN file", note: "All tracks in a single BIN file", selectable: true },
            {
              id: "split",
              name: "One BIN file per track",
              note: "A separate BIN file for each track",
              selectable: true,
            },
          ]}
          onSelect={(id) => {
            if (splitPrompt) void extract(splitPrompt, id === "split");
          }}
        />
      </Modal>
    </section>
  );
};

export { ExtractForm };
