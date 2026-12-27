import { useCallback, useEffect, useRef, useState } from "react";
import type { Localizer } from "../presentation/localization/index.ts";
import { releaseLargeEntries } from "../public/react/emulator-session-store.ts";
import type { CompressionWorkflowOptions, PublicOutput } from "../types/workflow-runtime-types.ts";
import {
  type ExtractProgress,
  extractErrorMessage,
  isChd,
  isNestedExtract,
  nextProgress,
  outputPath,
} from "./extract-service.ts";
import { useKeptZip } from "./use-kept-zip.ts";

/** What a download saves under: `zip` for several outputs, `single` (default: the output's own name) for one. */
type DownloadNames = { single?: string; zip: string };

const binCount = (entries: { filename: string }[]): number =>
  entries.filter((entry) => /\.bin$/i.test(entry.filename)).length;

// The ZIP holds the chosen outputs in list order. The same choice gives the same key.
const selectedOutputs = (outputs: PublicOutput[], ids: string[]) => {
  const selected = new Set(ids);
  return outputs.filter((output) => selected.has(output.path));
};

const loadCompressionRuntime = async () =>
  (await import("../platform/browser/workflow-runtime.ts")).browserRuntime.compression;

type RunProgressHandler = NonNullable<CompressionWorkflowOptions["onProgress"]>;

const extractFile = async (
  localizer: Localizer,
  request: {
    companions: File[];
    file: File;
    onProgress: RunProgressHandler;
    signal: AbortSignal;
    splitBin: boolean;
  },
) => {
  const { companions, file, onProgress, signal, splitBin } = request;
  const compression = await loadCompressionRuntime();
  const result = await compression.extract?.({
    source: file,
    ...(companions.length ? { companionFiles: companions } : {}),
    entries: [],
    extractAll: true,
    options: { chdSplitBin: splitBin, signal, onProgress },
  });
  if (!result) throw new Error(localizer.message("ui.extract.unavailable"));
  return result;
};

/** Whether the run was not cancelled and no newer run replaced it. */
const isActiveRun = (signal: AbortSignal, runId: number, runIdRef: { current: number }) =>
  !signal.aborted && runId === runIdRef.current;

/** Whether extracting one BIN per track gives more than one BIN, and more than the normal extraction does. */
const probeTrackSplit = async (localizer: Localizer, file: File, signal: AbortSignal): Promise<boolean> => {
  const { probe } = await loadCompressionRuntime();
  if (!probe) throw new Error(localizer.message("ui.extract.readUnavailable"));
  const normal = await probe({ source: file, options: { signal } });
  const split = await probe({ source: file, options: { chdSplitBin: true, signal } });
  return binCount(split.entries) > 1 && binCount(split.entries) > binCount(normal.entries);
};

const createOutputsZip = async (
  localizer: Localizer,
  request: { chosen: PublicOutput[]; onProgress: RunProgressHandler; outputName: string; signal: AbortSignal },
): Promise<PublicOutput> => {
  const { chosen, onProgress, outputName, signal } = request;
  const compression = await loadCompressionRuntime();
  const result = await compression.create?.({
    entries: chosen.map((output) => ({ filePath: output.path, filename: outputPath(output) })),
    format: "zip",
    options: { onProgress, outputName, preservePaths: true, signal, zipCodec: "store" },
  });
  if (!result) throw new Error(localizer.message("ui.extract.zipUnavailable"));
  const archive = "output" in result ? result.output : result;
  if (!archive) throw new Error(localizer.message("ui.extract.zipNotCreated"));
  return archive;
};

// A ZIP written for other choices is stale. It stays hidden until the choices match again.
const useWrittenZip = (keptZip: PublicOutput | null, outputs: PublicOutput[]) => {
  const [selectedKey, setSelectedKey] = useState("");
  const [keptZipKey, setKeptZipKey] = useState("");
  const choose = (ids: string[]) => {
    const chosen = selectedOutputs(outputs, ids);
    const key = JSON.stringify(chosen.map((output) => output.path));
    setSelectedKey(key);
    return { chosen, key };
  };
  return {
    choose,
    keepFor: setKeptZipKey,
    writtenZip: keptZip && keptZipKey === selectedKey ? keptZip : null,
  };
};

/** Extract and Convert share CD track choices, extraction and ZIP downloads. Unmounting releases outputs. */
const useExtractSession = (localizer: Localizer) => {
  const [outputs, setOutputs] = useState<PublicOutput[]>([]);
  const [busy, setBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [progress, setProgress] = useState<ExtractProgress | null>(null);
  const [zipProgress, setZipProgress] = useState<ExtractProgress | null>(null);
  const [splitPrompt, setSplitPrompt] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  /** The file name of the last download these outputs started. */
  const [savedName, setSavedName] = useState("");
  const outputRef = useRef<PublicOutput[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const { disposeZip, keptZip, saveKeptZip, writeZip, zipAbortRef } = useKeptZip();
  const { choose, keepFor, writtenZip } = useWrittenZip(keptZip, outputs);
  const runIdRef = useRef(0);

  const clearOutputs = useCallback(() => {
    disposeZip();
    const old = outputRef.current;
    outputRef.current = [];
    setOutputs([]);
    setSavedName("");
    setWarnings([]);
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
      const label = localizer.message("ui.extract.extracting", { name: file.name });
      const nestedLabel = localizer.message("ui.extract.nested", { name: file.name });
      setProgress({ label, percent: null });
      try {
        const result = await extractFile(localizer, {
          companions,
          file,
          onProgress: (event) => {
            if (runId !== runIdRef.current) return;
            const nested = isNestedExtract(event);
            setProgress((previous) => nextProgress(previous, nested ? nestedLabel : label, event.percent));
          },
          signal: abort.signal,
          splitBin,
        });
        if (runId !== runIdRef.current) {
          await Promise.all(result.outputs.map((output) => output.dispose()));
          return;
        }
        outputRef.current = result.outputs;
        setOutputs(result.outputs);
        setWarnings(result.warnings ?? []);
      } catch (cause) {
        if (isActiveRun(abort.signal, runId, runIdRef)) setError(extractErrorMessage(localizer, cause, file));
      } finally {
        if (runId === runIdRef.current) {
          abortRef.current = null;
          setBusy(false);
          setProgress(null);
        }
      }
    },
    [clearOutputs, localizer],
  );

  // A multi-track CD CHD can extract as one BIN or one BIN per track. Ask before extracting it.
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
      setProgress({ label: localizer.message("ui.extract.readingTracks", { name: file.name }), percent: null });
      let askSplit = false;
      try {
        askSplit = await probeTrackSplit(localizer, file, abort.signal);
        if (runId !== runIdRef.current) return;
      } catch (cause) {
        if (isActiveRun(abort.signal, runId, runIdRef)) setError(extractErrorMessage(localizer, cause, file));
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
    [extract, localizer],
  );

  /** The run was cancelled and is still winding down. */
  const isStopping = useCallback(() => !!abortRef.current?.signal.aborted, []);

  /** Drops the current run, prompt, error, and outputs before another source is staged. */
  const reset = useCallback(() => {
    runIdRef.current += 1;
    abortRef.current?.abort();
    clearOutputs();
    setSplitPrompt(null);
    setBusy(false);
    setError("");
    setProgress(null);
  }, [clearOutputs]);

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
    setError(localizer.message("ui.extract.cancelled"));
  };

  const saveSingleOutput = async (output: PublicOutput, name: string | undefined, interactive: boolean) => {
    const saving = outputRef.current;
    const fileName = name || output.fileName;
    await output.saveAs({ fileName, interactive });
    if (outputRef.current === saving) setSavedName(fileName);
  };

  // One file downloads under its own name, or `names.single` when given. Several files download together as
  // one uncompressed ZIP named `names.zip`. The ZIP's write also saves it, not interactively. `downloadZip`
  // saves it again (#1893). A download no tap started MUST pass `interactive: false`.
  const download = async (ids: string[], names: DownloadNames, interactive = true) => {
    if (downloadBusy) return;
    const saving = outputRef.current;
    const { chosen, key } = choose(ids);
    if (!chosen.length) return;
    setDownloadBusy(true);
    setError("");
    try {
      const [single] = chosen;
      if (chosen.length === 1 && single) {
        await saveSingleOutput(single, names.single, interactive);
        return;
      }
      const label = localizer.message("ui.extract.creatingZip", { name: names.zip });
      setZipProgress({ label, percent: null });
      const written = await writeZip({
        fileName: names.zip,
        onKept: () => keepFor(key),
        write: async (signal) => {
          const archive = await createOutputsZip(localizer, {
            chosen,
            onProgress: (event) => {
              if (!signal.aborted) setZipProgress((previous) => nextProgress(previous, label, event.percent));
            },
            outputName: names.zip,
            signal,
          });
          setZipProgress(null);
          return archive;
        },
      });
      if (written && outputRef.current === saving) setSavedName(names.zip);
    } catch (cause) {
      setError(extractErrorMessage(localizer, cause));
    } finally {
      setZipProgress(null);
      setDownloadBusy(false);
    }
  };

  const downloadZip = async (fileName: string) => {
    if (!writtenZip || downloadBusy) return;
    setDownloadBusy(true);
    setError("");
    try {
      await saveKeptZip(writtenZip, fileName);
      setSavedName(fileName);
    } catch (cause) {
      setError(extractErrorMessage(localizer, cause));
    } finally {
      setDownloadBusy(false);
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    zipAbortRef.current?.abort();
  };

  return {
    busy,
    cancel,
    cancelRun: () => abortRef.current?.abort(),
    cancelSplitPrompt,
    cancelZip: () => zipAbortRef.current?.abort(),
    choose,
    download,
    downloadBusy,
    downloadZip,
    error,
    extract,
    isStopping,
    outputs,
    progress,
    reset,
    savedName,
    setError,
    splitPrompt,
    startExtract,
    warnings,
    writtenZip,
    zipProgress,
  };
};

export { useExtractSession };
