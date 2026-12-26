import { normalizeVirtualFileName } from "../../workers/protocol/browser-opfs-source-ref.ts";
import { replaceCueFileReferences } from "../../workers/protocol/cue-file-utils.ts";
import { replaceGdiFileReferences } from "../../workers/protocol/gdi-file-utils.ts";
import { isRomSpecificCompressionFormat } from "../../lib/compression/container-format-registry.ts";
import { getPathBaseName } from "../../lib/path-utils.ts";
import { createRomWeaverOutputScope } from "../../lib/runtime/run-output-paths.ts";
import { createVfsPathId } from "../../storage/vfs/path-id.ts";
import { romTypeFromEmittedFile } from "../../lib/runtime/run-result-parsing.ts";
import {
  invokeRomWeaverCompressionCreateWorker,
  invokeRomWeaverExtractAllWorker,
  invokeRomWeaverExtractWorker,
  invokeRomWeaverIngestWorker,
  runRomWeaverProbeWorker,
} from "../../lib/runtime/wasm-command-runtime.ts";
import {
  createCompressionExtractResult,
  normalizeCompressionWorkerEntries,
} from "../../lib/runtime/workflow-runtime-worker-helpers.ts";
import {
  ensureBrowserStorageAvailableForOutput,
  withBrowserOutputStorageFailureContext,
} from "../../storage/browser/browser-output-storage-guard.ts";
import type {
  RuntimeArchiveCreateInput,
  RuntimeWorkerIo,
  WorkflowRuntime,
} from "../../types/workflow-runtime-adapter.ts";
import type { CompressionProbeInput } from "../../types/workflow-runtime-types.ts";
import { forwardArchiveProgress } from "../shared/workflow-runtime-progress.ts";
import { stripPrimaryChdTrackSuffix } from "./workflow-runtime-chd.ts";
import {
  EXTRACT_CHECKSUM_ALGORITHMS,
  emitBrowserWorkflowTrace,
  findExtractedFile,
  getPathDerivedFileName,
  isCueEntryName,
  normalizeRomSpecificEntryNameForSource,
  toLevelProfile,
  withCodecLevel,
} from "./workflow-runtime-helpers.ts";
import {
  browserVfs,
  filterOutputCandidatesAwayFromSource,
  getBrowserExtractOutputPathCandidates,
  sumBrowserVfsPathBytes,
} from "./workflow-runtime-vfs-cleanup.ts";

const ZIP_LIKE_EXTENSION_REGEX = /\.(zip|jar|apk|cbz|epub|xpi)$/i;
// First part (`.wbfs`) or continuation (`.wbf1`, `.wbf2`, ...) of a split WBFS set; group 1 is the shared stem.
const SPLIT_WBFS_PART_REGEX = /^(.+)\.wbf(?:s|\d+)$/i;
const zipAliasFiles = new WeakMap<File, File>();

const normalizeArchiveRelativePath = (value: string): string => {
  const normalized = String(value || "")
    .trim()
    .replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (
    !normalized ||
    normalized.startsWith("/") ||
    segments.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new Error(`Archive entry has an unsafe relative path: ${value}`);
  }
  return segments.join("/");
};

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

const toFileBlobPart = (source: ArrayBufferLike | Uint8Array): BlobPart => {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
};

const toZipAliasFileName = (value: string): string | null => {
  const normalized = String(value || "").trim();
  if (!(normalized && ZIP_LIKE_EXTENSION_REGEX.test(normalized)) || /\.zip$/i.test(normalized)) return null;
  return normalized.replace(/\.[^./\\]+$/, ".zip");
};

const resolveArchiveSourceFileName = (source: unknown): string => {
  if (typeof File !== "undefined" && source instanceof File) return source.name || "";
  if (!source || typeof source !== "object") return "";
  const record = source as Record<string, unknown>;
  if (typeof record.fileName === "string" && record.fileName.trim()) return record.fileName.trim();
  if (typeof record.name === "string" && record.name.trim()) return record.name.trim();
  if (typeof File !== "undefined" && record.source instanceof File) return record.source.name || "";
  return "";
};

const normalizeZipLikeArchiveSource = (source: unknown): unknown => {
  const fileName = resolveArchiveSourceFileName(source);
  const aliasFileName = toZipAliasFileName(fileName);
  if (!aliasFileName) return source;
  if (typeof File !== "undefined" && source instanceof File) {
    const cached = zipAliasFiles.get(source);
    if (cached) return cached;
    const alias = new File([source], aliasFileName, {
      lastModified: source.lastModified,
      type: source.type || "application/zip",
    });
    zipAliasFiles.set(source, alias);
    return alias;
  }
  if (!source || typeof source !== "object") return source;
  return {
    ...(source as Record<string, unknown>),
    fileName: aliasFileName,
    name: aliasFileName,
  };
};

const createArchiveEntrySource = (
  entry: ReturnType<typeof normalizeCompressionWorkerEntries>[number],
  fileName: string,
): Blob | File | string | Uint8Array | ArrayBufferLike | null => {
  if (entry.filePath) return entry.filePath;
  if (entry.file) return entry.file;
  let part: BlobPart;
  const bytes = entry.u8array || entry.arrayBuffer;
  const type = entry.text === undefined ? "application/octet-stream" : "text/plain";
  if (entry.text !== undefined) part = String(entry.text);
  else if (bytes) part = toFileBlobPart(bytes);
  else return null;
  if (typeof File !== "undefined") return new File([part], fileName, { type });
  return new Blob([part], { type });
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

const stageArchiveSources = async (
  workerIo: RuntimeWorkerIo,
  requests: Parameters<RuntimeWorkerIo["stageSources"]>[0],
) => {
  const staged = await workerIo.stageSources(requests);
  return {
    sources: staged,
    archive: staged[0],
    inputPaths: staged.map((entry) => entry.filePath),
    cleanup: async () => {
      await Promise.all(staged.map((entry) => entry.cleanup().catch(() => undefined)));
    },
  };
};

const stageBrowserCompressionEntries = async (
  entries: RuntimeArchiveCreateInput["entries"],
  workerIo: RuntimeWorkerIo,
) => {
  const pathPrefixRoot = `archive-create-${createVfsPathId()}`;
  const requests = normalizeCompressionWorkerEntries(entries).flatMap((entry, index) => {
    if (!entry) return [];
    const fileName = entry.fileName || entry.filename || entry.name || `entry-${index + 1}.bin`;
    const source = createArchiveEntrySource(entry, fileName);
    if (!source) throw new Error(`Archive entry data was not provided: ${fileName}`);
    // Split WBFS parts (`Game.wbfs`, `Game.wbf1`, ...) are staged side by side: the Rust create guard
    // (`ensure_split_wbfs_inputs_complete`) pairs a set's parts by their shared directory and name, so
    // parts staged in separate directories would each look like an incomplete set.
    const wbfsStem = SPLIT_WBFS_PART_REGEX.exec(getPathBaseName(normalizeArchiveRelativePath(fileName)))?.[1];
    const entryDirectory =
      wbfsStem === undefined ? `archive-entry-${index + 1}` : `archive-wbfs-${wbfsStem.toLowerCase()}`;
    return [
      {
        fallbackFileName: fileName,
        pathPrefix: `${pathPrefixRoot}/${entryDirectory}`,
        pathPrefixInPath: true,
        scope: "archive" as const,
        // A File already staged for an earlier create keeps its old directory (the stage cache is keyed
        // by File identity), which would split the set across directories; a fresh File restages it here.
        source: wbfsStem !== undefined && source instanceof File ? new File([source], source.name) : source,
      },
    ];
  });
  return {
    ...(await stageArchiveSources(workerIo, requests)),
    entryNames: requests.map((request) => request.fallbackFileName),
  };
};

const stageArchiveInputs = async (workerIo: RuntimeWorkerIo, input: CompressionProbeInput) => {
  const trace = { logLevel: input.options?.logLevel, onLog: input.options?.onLog };
  let requests: Parameters<RuntimeWorkerIo["stageSources"]>[0];
  if (input.companionFiles?.length) {
    const { source, companionFiles } = input;
    if (!(source instanceof File && companionFiles.every((file) => file instanceof File))) {
      throw new Error("Companion extraction requires a File source and File companions.");
    }
    const files = [source, ...companionFiles];
    const names = new Set<string>();
    const pathPrefix = `archive-input-${createVfsPathId()}`;
    // Disc sheets MUST preserve reference case; NFS instead requires fixed lowercase names.
    // Split WBFS parts MUST share the source stem so extraction keeps the output name.
    const sourceName = normalizeArchiveRelativePath(source.name);
    const isDisc = /\.(cue|gdi)$/i.test(sourceName);
    const stem = sourceName.replace(/\.[^.]*$/, "");
    const sharesStem = (name: string) => name.toLowerCase().startsWith(`${stem.toLowerCase()}.`);
    const keepStem = stem !== sourceName && companionFiles.every((file) => sharesStem(file.name));
    const stagedName = (name: string) => {
      if (isDisc) return normalizeVirtualFileName(name);
      return keepStem ? `${stem}${name.slice(stem.length).toLowerCase()}` : name.toLowerCase();
    };
    const stagedNames = files.map((file) => {
      const originalName = normalizeArchiveRelativePath(file.name);
      if (originalName.includes("/")) throw new Error("Companion filenames cannot contain directories.");
      const fileName = stagedName(originalName);
      if (names.has(fileName)) throw new Error("Duplicate companion filename.");
      names.add(fileName);
      return fileName;
    });
    const referenceNames = new Map(files.map((file, index) => [file.name.toLowerCase(), stagedNames[index]]));
    // Grouped uploads MUST use fresh File identities to keep cached standalone stages
    // from changing the directory or fixed basename of a companion.
    requests = await Promise.all(
      files.map(async (file, index) => {
        const fileName = stagedNames[index] || file.name;
        let stagedSource: Blob = file;
        if (isDisc && /\.(cue|gdi)$/i.test(file.name)) {
          const replaceReferences = /\.gdi$/i.test(file.name) ? replaceGdiFileReferences : replaceCueFileReferences;
          stagedSource = new Blob([
            replaceReferences(await file.text(), (name) => referenceNames.get(getPathBaseName(name).toLowerCase())),
          ]);
        }
        return {
          fallbackFileName: fileName,
          pathPrefix,
          pathPrefixInPath: true,
          scope: "archive" as const,
          source: new File([stagedSource], fileName),
          trace,
        };
      }),
    );
  } else {
    requests = [
      {
        fallbackFileName: "archive.bin",
        pathPrefix: "archive-input",
        scope: "archive",
        source: normalizeZipLikeArchiveSource(input.source),
        trace,
      },
    ];
  }
  const staged = await stageArchiveSources(workerIo, requests);
  if (!staged.archive) throw new Error("Archive was not staged.");
  return {
    archive: staged.archive,
    sources: staged.sources,
    knownInputPaths: staged.inputPaths,
    cleanup: staged.cleanup,
  };
};

const createBrowserArchiveRuntime = (workerIo: RuntimeWorkerIo): Partial<WorkflowRuntime["compression"]> => ({
  create: async (workflowInput) => {
    if (!("entries" in workflowInput)) throw new Error("archive runtime received non-archive create input");
    const trace = { logLevel: workflowInput.options?.logLevel, onLog: workflowInput.options?.onLog };
    const format = workflowInput.format || workflowInput.options?.compression || "7z";
    const staged = await stageBrowserCompressionEntries(workflowInput.entries, workerIo);
    try {
      const entryNames = staged.entryNames.map((name) => {
        const relativePath = normalizeArchiveRelativePath(name);
        if (format === "zip" && workflowInput.options?.preservePaths) return relativePath;
        return getPathBaseName(relativePath);
      });
      const codec = format === "zip" ? workflowInput.options?.zipCodec : workflowInput.options?.sevenZipCodec;
      const level = format === "zip" ? workflowInput.options?.zipLevel : workflowInput.options?.sevenZipLevel;
      const levelProfile = toLevelProfile(level);
      const codecEntries = withCodecLevel(codec, level);
      const inputTotalBytes = await sumBrowserVfsPathBytes(staged.inputPaths);
      const outputFileName = workflowInput.options?.outputName || (format === "zip" ? "archive.zip" : "archive.7z");
      emitBrowserWorkflowTrace(trace, "archive create names resolved", {
        codec,
        entryFileNames: normalizeCompressionWorkerEntries(workflowInput.entries).map(
          (entry) => entry.fileName || entry.filename || entry.name || "",
        ),
        format,
        inputPaths: staged.inputPaths,
        inputTotalBytes,
        outputFileName,
      });
      return {
        output: await workerIo.createWorkerOutput(
          await invokeRomWeaverCompressionCreateWorker(
            {
              codecs: codecEntries,
              entryNames,
              format,
              inputPaths: staged.inputPaths,
              invalidateMountCacheBeforeRun: true,
              knownInputPaths: staged.inputPaths,
              levelProfile,
              logLevel: workflowInput.options?.logLevel,
              outputFileName,
              signal: workflowInput.options?.signal,
              totalBytes: inputTotalBytes,
              threads: workflowInput.options?.threads,
            },
            forwardArchiveProgress("output", workflowInput.options?.onProgress),
            workflowInput.options?.onLog,
          ),
          outputFileName,
          "archive create worker did not return browser output",
        ),
      };
    } finally {
      await staged.cleanup().catch(() => undefined);
    }
  },
  extract: async (workflowInput) => {
    const stagedInputs = await stageArchiveInputs(workerIo, workflowInput);
    const { archive, knownInputPaths } = stagedInputs;
    try {
      // Extract-selected shares the extract-all output mapping: one pass writes every chosen entry, so a
      // solid archive decodes once. It keeps nested archives packed, since the caller picked them as files.
      const extractSelected = !workflowInput.extractAll && workflowInput.options?.extractSelected === true;
      if (workflowInput.extractAll || extractSelected) {
        const selectedEntries = extractSelected
          ? (workflowInput.entries || []).map((entryName) => String(entryName || "").trim()).filter(Boolean)
          : [];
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
      }
      if (workflowInput.options?.directExtract) {
        const selectedEntries = Array.isArray(workflowInput.entries)
          ? workflowInput.entries.map((entryName) => String(entryName || "").trim()).filter((entryName) => !!entryName)
          : [];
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
      }
      if (workflowInput.descendSinglePayload) {
        const outputScope = createRomWeaverOutputScope();
        const outDirPath = outputScope.rootPath;
        const selectedEntries = Array.isArray(workflowInput.entries)
          ? workflowInput.entries.map((entryName) => String(entryName || "").trim()).filter((entryName) => !!entryName)
          : [];
        const cleanupFailure = async (error: unknown): Promise<never> => {
          await outputScope.cleanup().catch(() => undefined);
          throw error;
        };
        const extractChecksumAlgorithms = Array.isArray(workflowInput.options?.extractChecksumAlgorithms)
          ? workflowInput.options.extractChecksumAlgorithms
              .map((algorithm) =>
                String(algorithm || "")
                  .trim()
                  .toLowerCase(),
              )
              .filter((algorithm) => !!algorithm)
          : [...EXTRACT_CHECKSUM_ALGORITHMS];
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
        // A split extraction fans a multi-track CD into per-track bins named "(Track N)"; the primary
        // ("Track 1") is rebased onto the source stem below. Ingest does not tag these per-track bins
        // with a disc_format, so detect the fan-out by counting the non-cue data leaves - only a split
        // (>1 data leaf) yields a "(Track 1)" primary to strip.
        const chdSplitBinEligible =
          extracted.assets.filter((asset) => {
            const entryKind = String(asset.kind || "").toLowerCase();
            const entryName = asset.fileName || getPathBaseName(asset.path, asset.path);
            return entryKind !== "cue" && !isCueEntryName(entryName);
          }).length > 1;
        const normalizedFormat = String(workflowInput.format || "")
          .trim()
          .toLowerCase();
        const sourceFileName = archive.fileName || getPathBaseName(archive.filePath, "archive.bin");
        const stagedSourceFileName = getPathDerivedFileName(archive.filePath, sourceFileName);
        // Patch intent: ingest surfaces the descended patch leaf in `patches` (no checksums/disc
        // structure); map it directly. ROM intent: map the `assets` leaves with full disc grouping.
        if (workflowInput.options?.patchFilter === true) {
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
        }
        const primaryDataEntry = extracted.assets.find((entry) => {
          const entryKind = String(entry.kind || "").toLowerCase();
          const entryName = entry.fileName || getPathBaseName(entry.path, entry.path);
          return entryKind !== "cue" && !isCueEntryName(entryName);
        });
        const outputCleanups = await outputScope
          .createOutputCleanups(
            extracted.assets.map((entry) => entry.path),
            (filePath) => browserVfs.remove(filePath),
          )
          .catch(cleanupFailure);
        const descendOutputs = await Promise.all(
          extracted.assets.map((entry, index) => {
            const extractedFileName = entry.fileName || getPathBaseName(entry.path, entry.path);
            const normalizedFileName = isRomSpecificCompressionFormat(normalizedFormat)
              ? normalizeRomSpecificEntryNameForSource(extractedFileName, stagedSourceFileName, sourceFileName)
              : extractedFileName;
            const fileName =
              chdSplitBinEligible && entry === primaryDataEntry
                ? stripPrimaryChdTrackSuffix(normalizedFileName)
                : normalizedFileName;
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
      }
      const outputs: Awaited<ReturnType<RuntimeWorkerIo["createWorkerOutput"]>>[] = [];
      for (const entryName of workflowInput.entries) {
        const outputScope = createRomWeaverOutputScope();
        try {
          const outDirPath = outputScope.rootPath;
          const outputPathCandidates = filterOutputCandidatesAwayFromSource(
            getBrowserExtractOutputPathCandidates(outDirPath, entryName),
            archive.filePath,
          );
          if (!outputPathCandidates.length) {
            throw new Error(`Browser extract output path conflicts with the active input: ${entryName}`);
          }
          const extractChecksumAlgorithms = Array.isArray(workflowInput.options?.extractChecksumAlgorithms)
            ? workflowInput.options.extractChecksumAlgorithms
                .map((algorithm) =>
                  String(algorithm || "")
                    .trim()
                    .toLowerCase(),
                )
                .filter((algorithm) => !!algorithm)
            : [...EXTRACT_CHECKSUM_ALGORITHMS];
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
          const selectMatchedOutput = async (extracted: Awaited<ReturnType<typeof runExtract>>) => {
            const candidateEntries = [
              ...extracted.assets,
              ...extracted.patches.map((patch) => ({
                fileName: patch.fileName,
                path: patch.leafPath,
                sizeBytes: patch.sizeBytes,
              })),
            ];
            let matched = findExtractedFile(candidateEntries, entryName);
            if (!matched) {
              for (const fallbackPath of outputPathCandidates) {
                const fallbackStat = await browserVfs.stat(fallbackPath);
                if (!fallbackStat) continue;
                matched = {
                  fileName: getPathBaseName(fallbackPath, entryName),
                  path: fallbackPath,
                  sizeBytes: fallbackStat.size,
                };
                break;
              }
            }
            if (matched) return matched;
            const emittedNames = candidateEntries.map(
              (entry) => entry.fileName || getPathBaseName(entry.path, entry.path),
            );
            throw new Error(
              `Archive entry was not extracted: ${entryName} (emitted: ${emittedNames.join(", ") || "none"})`,
            );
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
          const matched = await selectMatchedOutput(extracted);
          const [cleanup] = await outputScope.createOutputCleanups([matched.path], (filePath) =>
            browserVfs.remove(filePath),
          );
          if (!cleanup) throw new Error(`Archive entry cleanup was not created: ${entryName}`);
          outputs.push(await createOutput(matched, cleanup));
        } catch (error) {
          await outputScope.cleanup().catch(() => undefined);
          await Promise.all(outputs.map((output) => output.dispose().catch(() => undefined)));
          throw error;
        }
      }
      return createCompressionExtractResult(outputs);
    } finally {
      await stagedInputs.cleanup().catch(() => undefined);
    }
  },
  probe: async (workflowInput) => {
    const stagedInputs = await stageArchiveInputs(workerIo, workflowInput);
    const { archive, knownInputPaths } = stagedInputs;
    try {
      return await runRomWeaverProbeWorker(
        {
          logLevel: workflowInput.options?.logLevel,
          patchFilter: workflowInput.options?.patchFilter,
          romFilter: workflowInput.options?.romFilter,
          signal: workflowInput.options?.signal,
          sourcePath: archive.filePath,
          knownInputPaths,
          splitBin: workflowInput.options?.chdSplitBin,
          trimMembers: workflowInput.options?.trimMembers,
          discId: workflowInput.options?.discId,
        },
        forwardArchiveProgress("input", workflowInput.options?.onProgress, `Reading ${archive.fileName}...`),
        workflowInput.options?.onLog,
      );
    } finally {
      await stagedInputs.cleanup().catch(() => undefined);
    }
  },
});

export { createBrowserArchiveRuntime, stageArchiveInputs };
