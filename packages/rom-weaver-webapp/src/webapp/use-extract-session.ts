import { useCallback, useEffect, useRef, useState } from "react";
import type { Localizer } from "../presentation/localization/index.ts";
import { releaseLargeEntries } from "../public/react/emulator-session-store.ts";
import type { PublicOutput } from "../types/workflow-runtime-types.ts";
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

/**
 * One extract run and its downloads, shared by Extract and Convert: extracting every entry of a source,
 * asking how a multi-track CD CHD lays out its BINs, and saving one output as itself or several as one ZIP.
 * Unmounting cancels the run and frees its outputs.
 */
const useExtractSession = (localizer: Localizer) => {
  const [outputs, setOutputs] = useState<PublicOutput[]>([]);
  const [busy, setBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [progress, setProgress] = useState<ExtractProgress | null>(null);
  const [zipProgress, setZipProgress] = useState<ExtractProgress | null>(null);
  const [splitPrompt, setSplitPrompt] = useState<File | null>(null);
  const [error, setError] = useState("");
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
        const { browserRuntime } = await import("../platform/browser/workflow-runtime.ts");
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
        if (!result) throw new Error(localizer.message("ui.extract.unavailable"));
        if (runId !== runIdRef.current) {
          await Promise.all(result.outputs.map((output) => output.dispose()));
          return;
        }
        outputRef.current = result.outputs;
        setOutputs(result.outputs);
      } catch (cause) {
        if (!abort.signal.aborted && runId === runIdRef.current) setError(extractErrorMessage(localizer, cause, file));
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
      setProgress({ label: localizer.message("ui.extract.readingTracks", { name: file.name }), percent: null });
      let askSplit = false;
      try {
        const { browserRuntime } = await import("../platform/browser/workflow-runtime.ts");
        const probe = browserRuntime.compression.probe;
        if (!probe) throw new Error(localizer.message("ui.extract.readUnavailable"));
        const normal = await probe({ source: file, options: { signal: abort.signal } });
        const split = await probe({ source: file, options: { chdSplitBin: true, signal: abort.signal } });
        if (runId !== runIdRef.current) return;
        askSplit = binCount(split.entries) > 1 && binCount(split.entries) > binCount(normal.entries);
      } catch (cause) {
        if (!abort.signal.aborted && runId === runIdRef.current) setError(extractErrorMessage(localizer, cause, file));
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

  /** Drops the current run, its prompt, and its outputs before another source is staged. */
  const reset = useCallback(() => {
    runIdRef.current += 1;
    abortRef.current?.abort();
    clearOutputs();
    setSplitPrompt(null);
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

  // One file downloads as itself, under `names.single` when given; several download together as one
  // uncompressed ZIP named `names.zip`. The ZIP's write also saves it, not interactively. `downloadZip` is the
  // tap that saves it again (#1893).
  const download = async (ids: string[], names: DownloadNames) => {
    if (downloadBusy) return;
    const chosen = outputs.filter((output) => ids.includes(output.path));
    if (!chosen.length) return;
    const key = choose(ids);
    setDownloadBusy(true);
    setError("");
    try {
      const [single] = chosen;
      if (chosen.length === 1 && single) {
        await single.saveAs({ fileName: names.single || single.fileName, interactive: true });
        return;
      }
      const label = localizer.message("ui.extract.creatingZip", { name: names.zip });
      setZipProgress({ label, percent: null });
      await writeZip({
        fileName: names.zip,
        onKept: () => keepFor(key),
        write: async (signal) => {
          const { browserRuntime } = await import("../platform/browser/workflow-runtime.ts");
          const result = await browserRuntime.compression.create?.({
            entries: chosen.map((output) => ({ filePath: output.path, filename: outputPath(output) })),
            format: "zip",
            options: {
              onProgress: (event) => {
                if (!signal.aborted) setZipProgress((previous) => nextProgress(previous, label, event.percent));
              },
              outputName: names.zip,
              preservePaths: true,
              signal,
              zipCodec: "store",
            },
          });
          if (!result) throw new Error(localizer.message("ui.extract.zipUnavailable"));
          const archive = "output" in result ? result.output : result;
          if (!archive) throw new Error(localizer.message("ui.extract.zipNotCreated"));
          setZipProgress(null);
          return archive;
        },
      });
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
    outputs,
    progress,
    reset,
    setError,
    splitPrompt,
    startExtract,
    writtenZip,
    zipProgress,
  };
};

export { useExtractSession };
