import { useCallback, useEffect, useRef, useState } from "react";
import type { Disc } from "../lib/disc/disc-model.ts";
import { isDiscSheetName, readDiscSets } from "../lib/disc/disc-model.ts";
import { applyDiscLayout, readOutputDiscs } from "../lib/disc/disc-rewrite.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import { releaseLargeEntries } from "../public/react/emulator-session-store.ts";
import type { CompressionWorkflowOptions, PublicOutput } from "../types/workflow-runtime-types.ts";
import {
  type ExtractProgress,
  extractErrorMessage,
  isNestedExtract,
  nextProgress,
  outputPath,
} from "./extract-service.ts";
import { useKeptZip } from "./use-kept-zip.ts";

/** What a download saves under: `zip` for several outputs, `single` (default: the output's own name) for one. */
type DownloadNames = { single?: string; zip: string };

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
    /** Applies to a disc sheet source only; other sources are rewritten after extraction. */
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
    options: { chdSplitBin: isDiscSheetName(file.name) && splitBin, signal, onProgress },
  });
  if (!result) throw new Error(localizer.message("ui.extract.unavailable"));
  return result;
};

/** Whether the run was not cancelled and no newer run replaced it. */
const isActiveRun = (signal: AbortSignal, runId: number, runIdRef: { current: number }) =>
  !signal.aborted && runId === runIdRef.current;

const disposeAll = (outputs: PublicOutput[]) => Promise.all(outputs.map((output) => output.dispose()));

/** The extracted files, their discs, and the same files in the chosen BIN layout. */
type ExtractedSet = {
  base: PublicOutput[];
  created: PublicOutput[];
  discs: Disc<File>[];
  outputs: PublicOutput[];
  /** The layout `outputs` were written in. */
  split: boolean;
  /** Names the discs kept as stored. */
  layoutWarnings: string[];
};

const EMPTY_SET: ExtractedSet = { base: [], created: [], discs: [], layoutWarnings: [], outputs: [], split: false };

const layOutExtractedSet = async (
  base: PublicOutput[],
  split: boolean,
  options: { signal: AbortSignal; onProgress: RunProgressHandler },
): Promise<ExtractedSet> => {
  const discs = await readOutputDiscs(base);
  if (!discs.length) return { ...EMPTY_SET, base, outputs: base, split };
  const layout = await applyDiscLayout(base, { ...options, compression: await loadCompressionRuntime(), split });
  return { base, created: layout.created, discs, layoutWarnings: layout.warnings, outputs: layout.outputs, split };
};

type SelectDisc = (
  outputs: PublicOutput[],
) => Promise<{ cue: string; gdi: string; outputs: PublicOutput[] } | undefined>;

type WrittenSet = { set: ExtractedSet; warnings: string[] };

/** The files a source extracts to, in the chosen BIN layout. Null once a newer run replaced this one. */
const writeExtractedSet = async (
  localizer: Localizer,
  request: Parameters<typeof extractFile>[1],
  isStale: () => boolean,
  selectDisc?: SelectDisc,
): Promise<WrittenSet | null> => {
  const { companions, file, onProgress, signal, splitBin } = request;
  // A loose sheet describes its own disc. It extracts only when every track file is there.
  const sheetDiscs = isDiscSheetName(file.name) ? (await readDiscSets([file, ...companions])).discs : null;
  if (isStale()) return null;
  if (sheetDiscs?.some((disc) => disc.missing.length)) {
    return { set: { ...EMPTY_SET, discs: sheetDiscs }, warnings: [] };
  }
  const result = await extractFile(localizer, request);
  if (isStale()) {
    await disposeAll(result.outputs);
    return null;
  }
  const warnings = [...(result.warnings ?? [])];
  let next: ExtractedSet;
  try {
    const selected = sheetDiscs ? undefined : await selectDisc?.(result.outputs);
    if (selected) {
      const { cue, gdi, outputs } = selected;
      warnings.push(localizer.message("ui.convert.usedGdi", { cue, gdi }));
      const kept = new Set(outputs);
      const skipped = result.outputs.filter((output) => !kept.has(output));
      result.outputs = outputs;
      await disposeAll(skipped);
    }
    next = await layOutExtractedSet(result.outputs, splitBin, { onProgress, signal });
  } catch (cause) {
    await disposeAll(result.outputs);
    throw cause;
  }
  if (isStale()) {
    await disposeAll([...next.base, ...next.created]);
    return null;
  }
  // The disc warnings have their own wording beside the switch.
  if (sheetDiscs) return { set: { ...next, discs: sheetDiscs }, warnings: [] };
  return { set: next, warnings };
};

type RunContext = { isStale: () => boolean; onProgress: RunProgressHandler; signal: AbortSignal };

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

/** Extract and Convert share the BIN layout, extraction and ZIP downloads. Unmounting releases outputs. */
const useExtractSession = (localizer: Localizer, selectDisc?: SelectDisc) => {
  const [extracted, setExtracted] = useState<ExtractedSet>(EMPTY_SET);
  const { discs, outputs } = extracted;
  const [split, setSplitState] = useState(false);
  const splitRef = useRef(split);
  const sourceRef = useRef<{ file: File; companions: File[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [progress, setProgress] = useState<ExtractProgress | null>(null);
  const [zipProgress, setZipProgress] = useState<ExtractProgress | null>(null);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  /** The file name of the last download these outputs started. */
  const [savedName, setSavedName] = useState("");
  const setRef = useRef<ExtractedSet>(EMPTY_SET);
  const abortRef = useRef<AbortController | null>(null);
  const { disposeZip, keptZip, saveKeptZip, writeZip, zipAbortRef } = useKeptZip();
  const { choose, keepFor, writtenZip } = useWrittenZip(keptZip, outputs);
  const runIdRef = useRef(0);

  const publishSet = useCallback((next: ExtractedSet) => {
    setRef.current = next;
    setExtracted(next);
  }, []);

  const clearOutputs = useCallback(() => {
    disposeZip();
    const { base, created } = setRef.current;
    publishSet(EMPTY_SET);
    setSavedName("");
    setWarnings([]);
    void disposeAll([...base, ...created]);
  }, [disposeZip, publishSet]);

  /** Runs `task` as the current run, with its progress and error. */
  const runExtraction = useCallback(
    async (
      labels: { file?: File; label: string; nestedLabel?: string },
      task: (context: RunContext) => Promise<void>,
    ) => {
      const { file, label, nestedLabel = label } = labels;
      const runId = ++runIdRef.current;
      const abort = new AbortController();
      abortRef.current = abort;
      const isStale = () => runId !== runIdRef.current;
      setBusy(true);
      setError("");
      setProgress({ label, percent: null });
      const onProgress: RunProgressHandler = (event) => {
        if (isStale()) return;
        const nested = isNestedExtract(event);
        setProgress((previous) => nextProgress(previous, nested ? nestedLabel : label, event.percent));
      };
      try {
        await task({ isStale, onProgress, signal: abort.signal });
      } catch (cause) {
        if (isActiveRun(abort.signal, runId, runIdRef)) setError(extractErrorMessage(localizer, cause, file));
      } finally {
        if (!isStale()) {
          abortRef.current = null;
          setBusy(false);
          setProgress(null);
        }
      }
    },
    [localizer],
  );

  const extract = useCallback(
    async (file: File, companions: File[] = []) => {
      clearOutputs();
      sourceRef.current = { companions, file };
      // Extract publishes no running state, so it closes a paused disc-sized Test game itself.
      releaseLargeEntries({ announce: true });
      const labels = {
        file,
        label: localizer.message("ui.extract.extracting", { name: file.name }),
        nestedLabel: localizer.message("ui.extract.nested", { name: file.name }),
      };
      await runExtraction(labels, async ({ isStale, onProgress, signal }) => {
        const request = { companions, file, onProgress, signal, splitBin: splitRef.current };
        const written = await writeExtractedSet(localizer, request, isStale, selectDisc);
        if (!written) return;
        publishSet(written.set);
        setWarnings(written.warnings);
      });
    },
    [clearOutputs, localizer, publishSet, runExtraction, selectDisc],
  );

  /** Change the BIN layout, rewriting the files already extracted. */
  const setSplit = useCallback(
    async (next: boolean) => {
      splitRef.current = next;
      setSplitState(next);
      const current = setRef.current;
      if (!current.discs.length) return;
      const source = sourceRef.current;
      // A sheet source is written again from its files, so a GDI stays a GDI.
      if (source && isDiscSheetName(source.file.name)) {
        await extract(source.file, source.companions);
        return;
      }
      disposeZip();
      setSavedName("");
      const label = localizer.message("ui.extract.extracting", { name: current.discs[0]?.name ?? "" });
      const rewrite = runExtraction({ label }, async ({ isStale, onProgress, signal }) => {
        const laid = await layOutExtractedSet(current.base, next, { onProgress, signal });
        if (isStale()) {
          await disposeAll(laid.created);
          return;
        }
        publishSet(laid);
        void disposeAll(current.created);
      });
      const runId = runIdRef.current;
      await rewrite;
      // A cancelled or failed rewrite keeps the old files. The switch then returns to their layout.
      if (runId !== runIdRef.current || setRef.current !== current) return;
      splitRef.current = current.split;
      setSplitState(current.split);
    },
    [disposeZip, extract, localizer, publishSet, runExtraction],
  );

  /** The run was cancelled and is still winding down. */
  const isStopping = useCallback(() => !!abortRef.current?.signal.aborted, []);

  /** Drops the current run, prompt, error, and outputs before another source is staged. */
  const reset = useCallback(() => {
    runIdRef.current += 1;
    abortRef.current?.abort();
    // The stale run no longer clears this, and a kept one reads as stopping during a later run.
    abortRef.current = null;
    clearOutputs();
    setBusy(false);
    setError("");
    setProgress(null);
  }, [clearOutputs]);

  useEffect(
    () => () => {
      runIdRef.current += 1;
      abortRef.current?.abort();
      void disposeAll([...setRef.current.base, ...setRef.current.created]);
    },
    [],
  );

  const saveSingleOutput = async (output: PublicOutput, name: string | undefined, interactive: boolean) => {
    const saving = setRef.current;
    const fileName = name || output.fileName;
    await output.saveAs({ fileName, interactive });
    if (setRef.current === saving) setSavedName(fileName);
  };

  // One file downloads under its own name, or `names.single` when given. Several files download together as
  // one uncompressed ZIP named `names.zip`. The ZIP's write also saves it, not interactively. `downloadZip`
  // saves it again (#1893). A download no tap started MUST pass `interactive: false`.
  const download = async (ids: string[], names: DownloadNames, interactive = true) => {
    if (downloadBusy) return;
    const saving = setRef.current;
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
      if (written && setRef.current === saving) setSavedName(names.zip);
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
    cancelZip: () => zipAbortRef.current?.abort(),
    choose,
    discs,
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
    setSplit,
    /** The files as extracted, before any BIN layout rewrite. */
    sourceOutputs: extracted.base,
    split,
    warnings: [...warnings, ...extracted.layoutWarnings],
    writtenZip,
    zipProgress,
  };
};

export { useExtractSession };
