import { isRomSpecificCompressionFormat } from "../../lib/compression/container-format-registry.ts";
import { getPathBaseName } from "../../lib/path-utils.ts";
import { createRomWeaverOutputScope } from "../../lib/runtime/run-output-paths.ts";
import { romTypeFromEmittedFile } from "../../lib/runtime/run-result-parsing.ts";
import {
  invokeRomWeaverExtractAllWorker,
  invokeRomWeaverExtractWorker,
  invokeRomWeaverIngestWorker,
  runRomWeaverProbeWorker,
} from "../../lib/runtime/wasm-command-runtime.ts";
import { createCompressionExtractResult } from "../../lib/runtime/workflow-runtime-worker-helpers.ts";
import {
  ensureBrowserStorageAvailableForOutput,
  withBrowserOutputStorageFailureContext,
} from "../../storage/browser/browser-output-storage-guard.ts";
import type { ParsedIngestRomAsset } from "../../types/ingest.ts";
import type { RuntimeWorkerIo } from "../../types/workflow-runtime-adapter.ts";
import type { CompressionExtractInput, CompressionExtractResult } from "../../types/workflow-runtime-types.ts";
import { forwardArchiveProgress } from "../shared/workflow-runtime-progress.ts";
import { stripPrimaryChdTrackSuffix } from "./workflow-runtime-chd.ts";
import {
  EXTRACT_CHECKSUM_ALGORITHMS,
  type ExtractedFileEntry,
  findExtractedFile,
  getPathDerivedFileName,
  isCueEntryName,
  normalizeRomSpecificEntryNameForSource,
} from "./workflow-runtime-helpers.ts";
import {
  browserVfs,
  filterOutputCandidatesAwayFromSource,
  getBrowserExtractOutputPathCandidates,
} from "./workflow-runtime-vfs-cleanup.ts";

/** One extract call over inputs that are already staged. The caller owns the staged inputs' cleanup. */
type ArchiveExtractRun = {
  archive: Awaited<ReturnType<RuntimeWorkerIo["stageSource"]>>;
  knownInputPaths: string[];
  workerIo: RuntimeWorkerIo;
  workflowInput: CompressionExtractInput;
};

type IngestWorkerResult = Awaited<ReturnType<typeof invokeRomWeaverIngestWorker>>;
type OutputScope = ReturnType<typeof createRomWeaverOutputScope>;

const getExtractRelativePath = (rootPath: string, outputPath: string): string => {
  const normalizedRoot = rootPath.replace(/\\/g, "/").replace(/\/+$/, "");
  const normalizedOutput = outputPath.replace(/\\/g, "/");
  const prefix = `${normalizedRoot}/`;
  if (!normalizedOutput.startsWith(prefix)) {
    throw new Error(`Extracted output is outside its operation scope: ${outputPath}`);
  }
  const relativePath = normalizedOutput.slice(prefix.length).replace(/^\/+/, "");
  if (!relativePath) throw new Error(`Extracted output has no relative path: ${outputPath}`);
  return relativePath;
};

// Split-bin extraction is valid only for CD-class CHDs. The Rust chd-extract REJECTS the flag on DVD
// media ("only supported for cd media"), and the ingest command returns an explicit split intent
// unchanged (it auto-detects media only when the flag is absent). A pre-ingest probe reports the
// container's entries; a cue entry marks a CD (splittable) image, its absence a DVD/single-track
// image. Restores the media gate the descend used before `probe` replaced the removed `list` command.
const isDescendCdChd = async (
  archivePath: string,
  options: {
    logLevel?: Parameters<typeof runRomWeaverProbeWorker>[0]["logLevel"];
    onLog?: Parameters<typeof runRomWeaverProbeWorker>[2];
    signal?: AbortSignal;
  },
): Promise<boolean> => {
  const probed = await runRomWeaverProbeWorker(
    {
      logLevel: options.logLevel,
      signal: options.signal,
      sourcePath: archivePath,
    },
    undefined,
    options.onLog,
  ).catch(() => null);
  return !!probed?.entries?.some((entry) => /\.cue$/i.test(String(entry.filename || entry.fileName || "")));
};

const getSelectedEntries = (workflowInput: CompressionExtractInput): string[] =>
  Array.isArray(workflowInput.entries)
    ? workflowInput.entries.map((entryName) => String(entryName || "").trim()).filter((entryName) => !!entryName)
    : [];

const getExtractChecksumAlgorithms = (workflowInput: CompressionExtractInput): string[] =>
  Array.isArray(workflowInput.options?.extractChecksumAlgorithms)
    ? workflowInput.options.extractChecksumAlgorithms
        .map((algorithm) =>
          String(algorithm || "")
            .trim()
            .toLowerCase(),
        )
        .filter((algorithm) => !!algorithm)
    : [...EXTRACT_CHECKSUM_ALGORITHMS];

/** Extract the whole archive, or only the entries the caller picked, in one pass. */
const extractAllFiles = async (
  { archive, knownInputPaths, workerIo, workflowInput }: ArchiveExtractRun,
  extractSelected: boolean,
): Promise<CompressionExtractResult> => {
  const selectedEntries = extractSelected ? getSelectedEntries(workflowInput) : [];
  if (extractSelected && !selectedEntries.length) {
    throw new Error("Selected archive extraction requires at least one selected entry.");
  }
  const outputScope = createRomWeaverOutputScope();
  try {
    const extracted = await invokeRomWeaverExtractAllWorker(
      {
        inputPath: archive.filePath,
        interactiveSelectionEnabled: false,
        knownInputPaths,
        logLevel: workflowInput.options?.logLevel,
        noIgnore: true,
        ...(extractSelected ? { noNestedExtract: true, select: selectedEntries } : {}),
        outDirPath: outputScope.rootPath,
        signal: workflowInput.options?.signal,
        splitBin: workflowInput.options?.chdSplitBin,
        threads: workflowInput.options?.threads,
      },
      forwardArchiveProgress("input", workflowInput.options?.onProgress, `Extracting ${archive.fileName}...`),
      workflowInput.options?.onLog,
    );
    const outputCleanups = await outputScope.createOutputCleanups(
      extracted.map((entry) => entry.filePath),
      (filePath) => browserVfs.remove(filePath),
    );
    const outputs = await Promise.all(
      extracted.map(async (entry, index) => {
        const relativePath = getExtractRelativePath(outputScope.rootPath, entry.filePath);
        const fileName = getPathBaseName(relativePath, entry.fileName || "output.bin");
        const output = await workerIo.createWorkerOutput(
          {
            ...entry,
            cleanup: outputCleanups[index],
            fileName,
          },
          fileName,
          "archive extract-all worker did not return browser output",
        );
        return Object.assign(output, { relativePath });
      }),
    );
    // Every file of a run carries that run's warnings.
    return { ...createCompressionExtractResult(outputs), warnings: extracted[0]?.warnings };
  } catch (error) {
    await outputScope.cleanup().catch(() => undefined);
    throw error;
  }
};

/** Extract exactly one selected entry without classifying it. */
const extractDirectEntry = async ({
  archive,
  knownInputPaths,
  workerIo,
  workflowInput,
}: ArchiveExtractRun): Promise<CompressionExtractResult> => {
  const selectedEntries = getSelectedEntries(workflowInput);
  if (selectedEntries.length !== 1) {
    throw new Error("Direct archive extraction requires exactly one selected entry.");
  }
  const outputScope = createRomWeaverOutputScope();
  let outputCleanup: (() => Promise<void>) | undefined;
  try {
    const extracted = await invokeRomWeaverExtractWorker(
      {
        inputPath: archive.filePath,
        knownInputPaths,
        logLevel: workflowInput.options?.logLevel,
        noIgnore: true,
        noNestedExtract: true,
        outDirPath: outputScope.rootPath,
        select: selectedEntries,
        signal: workflowInput.options?.signal,
        threads: workflowInput.options?.threads,
      },
      forwardArchiveProgress("input", workflowInput.options?.onProgress, `Extracting ${archive.fileName}...`),
      workflowInput.options?.onLog,
    );
    if (!extracted.filePath) throw new Error("Direct archive extraction returned no output path.");
    [outputCleanup] = await outputScope.createOutputCleanups([extracted.filePath], (filePath) =>
      browserVfs.remove(filePath),
    );
    return createCompressionExtractResult([
      await workerIo.createWorkerOutput(
        { ...extracted, cleanup: outputCleanup },
        extracted.fileName || selectedEntries[0] || "output.bin",
        "direct archive extract worker did not return browser output",
      ),
    ]);
  } catch (error) {
    await outputCleanup?.().catch(() => undefined);
    await outputScope.cleanup().catch(() => undefined);
    throw error;
  }
};

const isDataAsset = (asset: ParsedIngestRomAsset): boolean => {
  const entryKind = String(asset.kind || "").toLowerCase();
  const entryName = asset.fileName || getPathBaseName(asset.path, asset.path);
  return entryKind !== "cue" && !isCueEntryName(entryName);
};

const createDescendPatchOutputs = async (
  { workerIo }: ArchiveExtractRun,
  extracted: IngestWorkerResult,
  outputScope: OutputScope,
  cleanupFailure: (error: unknown) => Promise<never>,
): Promise<CompressionExtractResult> => {
  const outputCleanups = await outputScope
    .createOutputCleanups(
      extracted.patches.map((patch) => patch.leafPath),
      (filePath) => browserVfs.remove(filePath),
    )
    .catch(cleanupFailure);
  const patchOutputs = await Promise.all(
    extracted.patches.map((patch, index) =>
      workerIo.createWorkerOutput(
        {
          cleanup: outputCleanups[index],
          fileName: patch.fileName,
          filePath: patch.leafPath,
          size: patch.sizeBytes,
        },
        patch.fileName,
        "archive descend extract worker did not return browser output",
      ),
    ),
  ).catch(cleanupFailure);
  return createCompressionExtractResult(patchOutputs);
};

const createDescendRomOutputs = async (
  { archive, workerIo, workflowInput }: ArchiveExtractRun,
  extracted: IngestWorkerResult,
  outputScope: OutputScope,
  cleanupFailure: (error: unknown) => Promise<never>,
): Promise<CompressionExtractResult> => {
  const dataAssets = extracted.assets.filter(isDataAsset);
  // A split extraction fans a multi-track CD into per-track bins named "(Track N)"; the primary
  // ("Track 1") is rebased onto the source stem below. Ingest does not tag these per-track bins
  // with a disc_format, so detect the fan-out by counting the non-cue data leaves - only a split
  // (>1 data leaf) yields a "(Track 1)" primary to strip.
  const splitPrimaryAsset = dataAssets.length > 1 ? dataAssets[0] : undefined;
  const normalizedFormat = String(workflowInput.format || "")
    .trim()
    .toLowerCase();
  const sourceFileName = archive.fileName || getPathBaseName(archive.filePath, "archive.bin");
  const stagedSourceFileName = getPathDerivedFileName(archive.filePath, sourceFileName);
  const getOutputFileName = (entry: ParsedIngestRomAsset): string => {
    const extractedFileName = entry.fileName || getPathBaseName(entry.path, entry.path);
    const normalizedFileName = isRomSpecificCompressionFormat(normalizedFormat)
      ? normalizeRomSpecificEntryNameForSource(extractedFileName, stagedSourceFileName, sourceFileName)
      : extractedFileName;
    return entry === splitPrimaryAsset ? stripPrimaryChdTrackSuffix(normalizedFileName) : normalizedFileName;
  };
  const outputCleanups = await outputScope
    .createOutputCleanups(
      extracted.assets.map((entry) => entry.path),
      (filePath) => browserVfs.remove(filePath),
    )
    .catch(cleanupFailure);
  const descendOutputs = await Promise.all(
    extracted.assets.map((entry, index) => {
      const fileName = getOutputFileName(entry);
      return workerIo.createWorkerOutput(
        {
          // Ingest hashes ROM leaves only (rom-only), so a `.cue`/`.gdi` sheet asset carries an
          // empty checksum map; treat that as "no checksums" to match the prior rom-only extract
          // (which omitted sheet checksums entirely) rather than surfacing an empty `{}`.
          checksums: Object.keys(entry.checksums).length ? entry.checksums : undefined,
          checksumVariants: entry.checksumVariants.length ? entry.checksumVariants : undefined,
          cleanup: outputCleanups[index],
          // Disc structure folded in by Rust so the host groups + renders a disc without
          // re-parsing the sheet (see `attach_disc_group_details`).
          cueText: entry.cueText,
          discGroupId: entry.discGroupId,
          fileName,
          filePath: entry.path,
          gdiText: entry.gdiText,
          romType: romTypeFromEmittedFile(entry),
          size: entry.sizeBytes,
          // Per-file extract time (the step that produced this leaf); falls back to the whole
          // extract's elapsed time when the runtime did not report a per-file value.
          timing: typeof entry.extractTimeMs === "number" ? { elapsedMs: entry.extractTimeMs } : extracted.timing,
          trackNumber: entry.trackNumber,
        },
        fileName,
        "archive descend extract worker did not return browser output",
      );
    }),
  ).catch(cleanupFailure);
  return createCompressionExtractResult(descendOutputs);
};

/** Descend through nested containers to the single payload and return its leaves. */
const extractSinglePayload = async (run: ArchiveExtractRun): Promise<CompressionExtractResult> => {
  const { archive, knownInputPaths, workflowInput } = run;
  const outputScope = createRomWeaverOutputScope();
  const outDirPath = outputScope.rootPath;
  const selectedEntries = getSelectedEntries(workflowInput);
  const cleanupFailure = async (error: unknown): Promise<never> => {
    await outputScope.cleanup().catch(() => undefined);
    throw error;
  };
  const extractChecksumAlgorithms = getExtractChecksumAlgorithms(workflowInput);
  // Ingest auto-classifies the descended payload as ROM or patch (no rom/patch filter arg)
  // and descends nested containers by default, so the single inner payload is reached and
  // returned in `assets` (ROM) or `patches` (patch). ROM leaves hash inline (rom-only).
  const extracted = await invokeRomWeaverIngestWorker(
    {
      ...(extractChecksumAlgorithms.length ? { checksumAlgorithms: extractChecksumAlgorithms } : {}),
      ...(typeof workflowInput.options?.interactiveSelectionEnabled === "boolean"
        ? { interactiveSelectionEnabled: workflowInput.options.interactiveSelectionEnabled }
        : {}),
      knownInputPaths,
      logLevel: workflowInput.options?.logLevel,
      outDirPath,
      select: selectedEntries,
      signal: workflowInput.options?.signal,
      sourcePath: archive.filePath,
      // Force a split only when the user asked AND a pre-ingest probe shows a CD (cue-bearing)
      // container; otherwise pass an explicit false. Passing the raw intent breaks two ways: an
      // explicit true on DVD media makes Rust chd-extract error, and an absent flag lets a
      // multi-track CD default to per-track split, overriding the descend's merged-single-bin
      // default.
      splitBin:
        workflowInput.options?.chdSplitBin === true &&
        (await isDescendCdChd(archive.filePath, {
          logLevel: workflowInput.options?.logLevel,
          onLog: workflowInput.options?.onLog,
          signal: workflowInput.options?.signal,
        })),
      threads: workflowInput.options?.threads,
    },
    forwardArchiveProgress("input", workflowInput.options?.onProgress, `Extracting ${archive.fileName}...`),
    workflowInput.options?.onLog,
  ).catch(cleanupFailure);
  // Patch intent: ingest surfaces the descended patch leaf in `patches` (no checksums/disc
  // structure); map it directly. ROM intent: map the `assets` leaves with full disc grouping.
  return workflowInput.options?.patchFilter === true
    ? createDescendPatchOutputs(run, extracted, outputScope, cleanupFailure)
    : createDescendRomOutputs(run, extracted, outputScope, cleanupFailure);
};

/** An expected output path that exists although the engine did not report it. */
const findFallbackOutput = async (
  entryName: string,
  outputPathCandidates: string[],
): Promise<ExtractedFileEntry | null> => {
  for (const fallbackPath of outputPathCandidates) {
    const fallbackStat = await browserVfs.stat(fallbackPath);
    if (!fallbackStat) continue;
    return {
      fileName: getPathBaseName(fallbackPath, entryName),
      path: fallbackPath,
      sizeBytes: fallbackStat.size,
    };
  }
  return null;
};

const selectMatchedOutput = async (
  extracted: IngestWorkerResult,
  entryName: string,
  outputPathCandidates: string[],
): Promise<ExtractedFileEntry> => {
  const candidateEntries = [
    ...extracted.assets,
    ...extracted.patches.map((patch) => ({
      fileName: patch.fileName,
      path: patch.leafPath,
      sizeBytes: patch.sizeBytes,
    })),
  ];
  const matched =
    findExtractedFile(candidateEntries, entryName) || (await findFallbackOutput(entryName, outputPathCandidates));
  if (matched) return matched;
  const emittedNames = candidateEntries.map((entry) => entry.fileName || getPathBaseName(entry.path, entry.path));
  throw new Error(`Archive entry was not extracted: ${entryName} (emitted: ${emittedNames.join(", ") || "none"})`);
};

const extractNamedEntry = async (
  { archive, knownInputPaths, workerIo, workflowInput }: ArchiveExtractRun,
  entryName: string,
  outputScope: OutputScope,
) => {
  const outDirPath = outputScope.rootPath;
  const outputPathCandidates = filterOutputCandidatesAwayFromSource(
    getBrowserExtractOutputPathCandidates(outDirPath, entryName),
    archive.filePath,
  );
  if (!outputPathCandidates.length) {
    throw new Error(`Browser extract output path conflicts with the active input: ${entryName}`);
  }
  const extractChecksumAlgorithms = getExtractChecksumAlgorithms(workflowInput);
  const runExtract = () =>
    // Single-level (`noNestedExtract`) ingest of just this entry; ingest auto-classifies
    // it as ROM (→ assets) or patch (→ patches) and hashes ROM leaves inline (rom-only).
    invokeRomWeaverIngestWorker(
      {
        ...(extractChecksumAlgorithms.length ? { checksumAlgorithms: extractChecksumAlgorithms } : {}),
        logLevel: workflowInput.options?.logLevel,
        noNestedExtract: true,
        outDirPath,
        select: [entryName],
        signal: workflowInput.options?.signal,
        sourcePath: archive.filePath,
        knownInputPaths,
        threads: workflowInput.options?.threads,
      },
      forwardArchiveProgress("input", workflowInput.options?.onProgress, `Extracting ${entryName}...`),
      workflowInput.options?.onLog,
    );
  const requiredBytes = null;
  const operationLabel = `extract \`${entryName}\``;
  await ensureBrowserStorageAvailableForOutput({
    operationLabel,
    requiredBytes,
  });
  const runExtractWithStorageContext = async () => {
    try {
      return await runExtract();
    } catch (error) {
      throw await withBrowserOutputStorageFailureContext(error, {
        operationLabel,
        requiredBytes,
      });
    }
  };
  const createOutput = (
    matched: {
      checksums?: Record<string, string>;
      discFormat?: string;
      fileName: string;
      path: string;
      platform?: string;
      sizeBytes?: number;
    },
    cleanup: () => Promise<void>,
  ) =>
    workerIo.createWorkerOutput(
      {
        checksums: matched.checksums,
        cleanup,
        fileName: entryName,
        filePath: matched.path,
        romType: romTypeFromEmittedFile(matched),
        size: matched.sizeBytes,
      },
      entryName,
      "archive extract worker did not return browser output",
    );

  const extracted = await runExtractWithStorageContext();
  const matched = await selectMatchedOutput(extracted, entryName, outputPathCandidates);
  const [cleanup] = await outputScope.createOutputCleanups([matched.path], (filePath) => browserVfs.remove(filePath));
  if (!cleanup) throw new Error(`Archive entry cleanup was not created: ${entryName}`);
  return createOutput(matched, cleanup);
};

/** Extract each named entry in its own pass and classify it as a ROM or a patch. */
const extractNamedEntries = async (run: ArchiveExtractRun): Promise<CompressionExtractResult> => {
  const outputs: Awaited<ReturnType<RuntimeWorkerIo["createWorkerOutput"]>>[] = [];
  for (const entryName of run.workflowInput.entries) {
    const outputScope = createRomWeaverOutputScope();
    try {
      outputs.push(await extractNamedEntry(run, entryName, outputScope));
    } catch (error) {
      await outputScope.cleanup().catch(() => undefined);
      await Promise.all(outputs.map((output) => output.dispose().catch(() => undefined)));
      throw error;
    }
  }
  return createCompressionExtractResult(outputs);
};

const extractArchive = async (run: ArchiveExtractRun): Promise<CompressionExtractResult> => {
  const { workflowInput } = run;
  // Extract-selected shares the extract-all output mapping: one pass writes every chosen entry, so a
  // solid archive decodes once. It keeps nested archives packed, since the caller picked them as files.
  const extractSelected = !workflowInput.extractAll && workflowInput.options?.extractSelected === true;
  if (workflowInput.extractAll || extractSelected) return extractAllFiles(run, extractSelected);
  if (workflowInput.options?.directExtract) return extractDirectEntry(run);
  if (workflowInput.descendSinglePayload) return extractSinglePayload(run);
  return extractNamedEntries(run);
};

export { extractArchive };
