import { ROM_WEAVER_FILE_FILTERS } from "../../wasm/generated/rom-weaver-format-metadata.ts";
import { isVfsFileRef } from "../../storage/vfs/source-ref.ts";
import type { ParsedIngestRomAsset } from "../../types/ingest.ts";
import { identificationWithUnavailableData, type ParsedIdentifyResolution } from "../../types/identify.ts";
import type { SourceObject, SourceRef } from "../../types/source.ts";
import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import { isNfsPartName } from "./nfs-inputs.ts";
import type { ApplyWorkflowOptions, CreateWorkflowOptions } from "../../types/workflow-runtime-types.ts";
import type { ExtractedFileEntry, ExtractStepDetails } from "../../wasm/index.ts";
import { createArchiveSourceBlob } from "../archive-utils.ts";
import { STANDARD_CHECKSUM_ALGORITHMS } from "../checksum-algorithms.ts";
import { RomWeaverError, throwIfAborted, toRomWeaverError } from "../errors.ts";
import { emitTraceLog } from "../logging.ts";
import { createPatchFileFromPublicOutput } from "../runtime/public-output-bin-file.ts";
import { XBOX_PLATFORM } from "../compression/disc-image-policy.ts";
import { romTypeFromEmittedFile } from "../runtime/run-result-parsing.ts";
import { transferRetainedOutputOwnership } from "../runtime/workflow-runtime-worker-helpers.ts";
import { isCueEntryFileName, isGdiEntryFileName } from "./archive.ts";
import type { PatchFileInstance } from "./binary-service.ts";
import {
  createLazyPatchFile,
  decodeUtf8,
  getPatchFileBlob,
  getPatchFileBytes,
  getPatchFileExternalSource,
  getPatchFileHandle,
  isLazyExternalPatchFile,
} from "./binary-service.ts";
import { buildDescentParentCompressions, type DescentExtractStep } from "./input-archive-descent-chain.ts";
import {
  buildPatchArchiveLeaves,
  getPatchLeafFileForSelection,
  getPatchLeafParentCompressionsForSelection,
  resolvePatchArchiveLeaf,
} from "./input-archive-patch-leaves.ts";
import {
  attachInputPreparationMetrics,
  type InputAsset,
  makeCueAsset,
  makeGdiAsset,
  makeInputId,
  makeRomAsset,
  makeTrackAsset,
} from "./input-assets.ts";
import { inheritSourceIdentificationPolicy, shouldIdentifySource } from "./input-identification-policy.ts";
import { classifyPatcherInput } from "./input-classification.ts";
import {
  DEFAULT_INPUT_PREPARATION_RUNTIME,
  type InputPreparationRuntime,
  resolveInputPreparationRuntime,
} from "./input-preparation-compression.ts";
import { getBaseFileName, normalizeArchiveEntryName } from "./path-utils.ts";
import { parseCueFile } from "./rom-specific-file-utils.ts";

type ArchiveEntryLike = {
  archiveEntryType?: string;
  fileName?: string;
  filename: string;
  size?: number;
};
type InputPreparationOptions = ApplyWorkflowOptions | CreateWorkflowOptions | undefined;
type InputPreparationRuntimeLike = InputPreparationRuntime | Pick<WorkflowRuntime, "name">;
type CompressionExtractOverrides = {
  checksumAlgorithms?: string[];
  interactiveSelectionEnabled?: boolean;
};
type CompressionEntryKindFilter = {
  romFilter?: boolean;
  patchFilter?: boolean;
};
type ArchiveFileBackedSource = Blob | FileSystemFileHandle | string;
type ArchiveFileBackedPatchFile = PatchFileInstance & {
  _archiveFileBackedSource?: ArchiveFileBackedSource | null;
};
const describeArchiveFileForTrace = (file: PatchFileInstance) => ({
  fileName: file.fileName || "input.bin",
  filePath: typeof file.filePath === "string" ? file.filePath : "",
  fileSize: typeof file.fileSize === "number" && Number.isFinite(file.fileSize) ? file.fileSize : 0,
  isLazyExternal: isLazyExternalPatchFile(file),
  romSpecificOutput: !!(file as { _romSpecificDecompressionOutput?: boolean })._romSpecificDecompressionOutput,
});

const traceArchivePreparation = (
  options: InputPreparationOptions,
  message: string,
  details: Record<string, unknown> = {},
) => {
  if (options?.logging?.level !== "trace") return;
  emitTraceLog({ logLevel: "trace", namespace: "workflow:input-archive", onLog: options.onLog }, message, {
    ...details,
    operation: "input-archive",
  });
};

const summarizeEntryNames = (entries: ArchiveEntryLike[], maxCount = 8) =>
  entries.slice(0, maxCount).map((entry) => entry.filename);

const getNamedArchiveBlobSource = (blob: Blob, fileName?: string | null): Blob => {
  const currentName = (blob as Blob & { name?: unknown }).name;
  if (typeof currentName === "string" && currentName.trim()) return blob;
  const resolvedFileName = fileName || "archive.bin";
  if (typeof File === "function") {
    return new File([blob], resolvedFileName, {
      lastModified:
        typeof (blob as Blob & { lastModified?: unknown }).lastModified === "number"
          ? (blob as Blob & { lastModified: number }).lastModified
          : undefined,
      type: blob.type || "application/octet-stream",
    });
  }
  return Object.assign(blob.slice(0, blob.size, blob.type || "application/octet-stream"), {
    name: resolvedFileName,
  });
};

const getArchiveFileBackedSource = (archiveFile: PatchFileInstance): ArchiveFileBackedSource => {
  const externalSource = getPatchFileExternalSource(archiveFile, archiveFile.fileName || "archive.bin");
  if (externalSource) {
    if (isVfsFileRef(externalSource.source)) return externalSource.source.path;
    return externalSource.source as ArchiveFileBackedSource;
  }
  if (typeof archiveFile.filePath === "string" && archiveFile.filePath.trim()) return archiveFile.filePath;
  const fileHandle = getPatchFileHandle(archiveFile);
  if (fileHandle) return fileHandle;
  const blob = getPatchFileBlob(archiveFile);
  if (blob) return getNamedArchiveBlobSource(blob, archiveFile.fileName);
  const cachedSource = (archiveFile as ArchiveFileBackedPatchFile)._archiveFileBackedSource;
  if (cachedSource) return cachedSource;
  const materializedSource = createArchiveSourceBlob(
    getPatchFileBytes(archiveFile),
    archiveFile.fileName || "archive.bin",
  );
  (archiveFile as ArchiveFileBackedPatchFile)._archiveFileBackedSource = materializedSource;
  return materializedSource;
};

const getCompressionFormat = (file: PatchFileInstance) => {
  if (isNfsPartName(file.fileName)) return "nfs";
  const classification = classifyPatcherInput(file);
  if (classification.kind !== "compression") throw new Error(`${file.fileName || "Input"} is not a compression input`);
  return classification.compressionFormat;
};

const isCompressionFile = (file: PatchFileInstance) => classifyPatcherInput(file).kind === "compression";

const getCompressionRuntimeSource = (file: PatchFileInstance): SourceRef => {
  const source = getArchiveFileBackedSource(file);
  const sourceFileName = typeof source === "string" ? getBaseFileName(source) : "";
  const runtimeSource: SourceObject = {
    fileName: file.fileName || sourceFileName || "input.bin",
    source,
  };
  if (typeof file.fileSize === "number" && Number.isFinite(file.fileSize)) runtimeSource.size = file.fileSize;
  return runtimeSource;
};

const getCompressionRuntimeOptions = (
  options: InputPreparationOptions,
  overrides: CompressionExtractOverrides = {},
  kindFilter: CompressionEntryKindFilter = {},
) => ({
  ...(Array.isArray(overrides.checksumAlgorithms)
    ? { extractChecksumAlgorithms: [...overrides.checksumAlgorithms] }
    : {}),
  ...(typeof overrides.interactiveSelectionEnabled === "boolean"
    ? { interactiveSelectionEnabled: overrides.interactiveSelectionEnabled }
    : {}),
  ...(kindFilter.romFilter ? { romFilter: true } : {}),
  ...(kindFilter.patchFilter ? { patchFilter: true } : {}),
  logLevel: options?.logging?.level,
  onLog: options?.onLog,
  onProgress: options?.onProgress,
  threads: options?.workers?.threads,
});

const listCompressionEntries = async (
  file: PatchFileInstance,
  options: InputPreparationOptions,
  runtime: InputPreparationRuntimeLike = DEFAULT_INPUT_PREPARATION_RUNTIME,
  kindFilter: CompressionEntryKindFilter = {},
  overrides: CompressionExtractOverrides = {},
) => {
  const result = await listCompressionEntryResult(file, options, runtime, kindFilter, overrides);
  return result.entries || [];
};

/**
 * Drop routing MUST inspect nested leaves before choosing a ROM or patch bucket.
 * Direct payloads keep the metadata-only fast path; ambiguous wrappers use the
 * core's bounded recursive extraction and release its temporary outputs.
 */
const listDroppedArchiveEntryNames = async (source: SourceRef): Promise<string[]> => {
  const file = await createLazyPatchFile(source, "archive.bin");
  const entries = await listCompressionEntries(file, undefined);
  const names = entries
    .map((entry) => (typeof entry === "string" ? entry : String((entry as { filename?: string }).filename || "")))
    .filter((name) => !!name);
  const hasDirectPayload = names.some((name) => {
    const normalized = name.toLowerCase();
    return (
      [...ROM_WEAVER_FILE_FILTERS.romExtensions, ...ROM_WEAVER_FILE_FILTERS.patchExtensions].some(
        (extension) => normalized.endsWith(extension) || normalized.endsWith(`${extension}1`),
      ) || /^(?:\.\/|\/)?rom-weaver-(?:weave|bundle)\.json$/i.test(name.replaceAll("\\", "/"))
    );
  });
  if (hasDirectPayload || !names.some((name) => classifyPatcherInput({ fileName: name }).kind === "compression"))
    return names;
  const runtime = await resolveInputPreparationRuntime(DEFAULT_INPUT_PREPARATION_RUNTIME);
  if (!runtime.compression.extract) throw new Error("Compression extraction is unavailable");
  const result = await runtime.compression.extract({
    source: getCompressionRuntimeSource(file),
    format: getCompressionFormat(file),
    entries: [],
    extractAll: true,
    options: { interactiveSelectionEnabled: false },
  });
  try {
    return result.outputs.map((output) => output.relativePath || output.fileName);
  } finally {
    await Promise.all(result.outputs.map(async (output) => output.cleanup?.()));
  }
};

/**
 * Ask Rust ingest what an ambiguous drop (an extension-less file, or a compressed wrapper whose payload
 * has no extension) holds, before the drop is routed: "patch" when ingest describes it as a patch by
 * signature, "rom" when it is a ROM candidate, `undefined` when ingest is unavailable or fails. The
 * extracted leaves exist only for this answer and are released before returning.
 */
const probeDroppedInputKind = async (source: File, signal?: AbortSignal): Promise<"patch" | "rom" | undefined> => {
  const runtime = await resolveInputPreparationRuntime(DEFAULT_INPUT_PREPARATION_RUNTIME);
  if (!runtime.ingest?.run) return undefined;
  let ingested: Awaited<ReturnType<NonNullable<typeof runtime.ingest.run>>>;
  try {
    ingested = await runtime.ingest.run({
      checksumAlgorithms: ["crc32"],
      fileName: source.name,
      identify: false,
      interactiveSelectionEnabled: false,
      ...(signal ? { signal } : {}),
      source,
    });
  } catch {
    return undefined;
  }
  await Promise.all(
    [...ingested.outputs, ...ingested.patchOutputs].map(async (output) => output.dispose().catch(() => undefined)),
  );
  const { isRom, kind, patches } = ingested.result;
  return kind === "patch" && !isRom && patches.length > 0 ? "patch" : "rom";
};

// Cache immutable entry listings across routing, CHD mode, naming, and preflight
// passes. Key the underlying File/Blob when wrappers differ; evict failures so
// retries re-list.
const listEntryResultCache = new WeakMap<object, Map<string, ReturnType<typeof computeListCompressionEntryResult>>>();

const getListEntryCacheKeyObject = (file: PatchFileInstance): object => (file as { _file?: object })._file ?? file;

const listCompressionEntryResult = (
  file: PatchFileInstance,
  options: InputPreparationOptions,
  runtime: InputPreparationRuntimeLike = DEFAULT_INPUT_PREPARATION_RUNTIME,
  kindFilter: CompressionEntryKindFilter = {},
  overrides: CompressionExtractOverrides = {},
): ReturnType<typeof computeListCompressionEntryResult> => {
  const keyObject = getListEntryCacheKeyObject(file);
  let perFile = listEntryResultCache.get(keyObject);
  if (!perFile) {
    perFile = new Map();
    listEntryResultCache.set(keyObject, perFile);
  }
  const cacheKey = `${!!kindFilter.romFilter}|${!!kindFilter.patchFilter}|${JSON.stringify(overrides ?? {})}`;
  const existing = perFile.get(cacheKey);
  if (existing) return existing;
  const pending = computeListCompressionEntryResult(file, options, runtime, kindFilter, overrides);
  perFile.set(cacheKey, pending);
  void pending.catch(() => {
    if (perFile?.get(cacheKey) === pending) perFile.delete(cacheKey);
  });
  return pending;
};

const computeListCompressionEntryResult = async (
  file: PatchFileInstance,
  options: InputPreparationOptions,
  runtime: InputPreparationRuntimeLike = DEFAULT_INPUT_PREPARATION_RUNTIME,
  kindFilter: CompressionEntryKindFilter = {},
  overrides: CompressionExtractOverrides = {},
) => {
  const resolvedRuntime = await resolveInputPreparationRuntime(runtime);
  if (!resolvedRuntime.compression.probe) throw new Error("Container probe is unavailable");
  const compressionFormat = getCompressionFormat(file);
  traceArchivePreparation(options, "input.archive.list.start", {
    compressionFormat,
    file: describeArchiveFileForTrace(file),
    patchFilter: !!kindFilter.patchFilter,
    romFilter: !!kindFilter.romFilter,
    runtime: resolvedRuntime.name,
  });
  const result = await resolvedRuntime.compression.probe({
    format: compressionFormat,
    options: getCompressionRuntimeOptions(options, overrides, kindFilter),
    source: getCompressionRuntimeSource(file),
  });
  const entries = result.entries || [];
  traceArchivePreparation(options, "input.archive.list.finish", {
    compressionFormat,
    entryCount: entries.length,
    entrySample: summarizeEntryNames(entries),
    file: describeArchiveFileForTrace(file),
    patchFilter: !!kindFilter.patchFilter,
    romFilter: !!kindFilter.romFilter,
    runtime: resolvedRuntime.name,
  });
  return { ...result, entries };
};

const normalizeSelectedEntryNames = (entryNames: readonly string[] | undefined): string[] =>
  (Array.isArray(entryNames) ? entryNames : [])
    .map((entryName) => String(entryName || "").trim())
    .filter((entryName) => !!entryName);

const recordExtractTime = (extracted: PatchFileInstance, extractTimeMs: number | undefined): void => {
  if (typeof extractTimeMs === "number" && Number.isFinite(extractTimeMs)) {
    (extracted as PatchFileInstance & { _extractTimeMs?: number })._extractTimeMs = Math.max(0, extractTimeMs);
  }
};

/** Resolve a single compressed input/patch FILE with one recursive `extract` (no `list`): the Rust
 * core descends nested containers and resolves a single payload per level via the interactive
 * callback, returning the bottom leaf file. Used by the patch (and rom file-staging) path. */
const resolveArchiveInputFileByDescent = async (
  file: PatchFileInstance,
  role: "rom" | "patch",
  options: InputPreparationOptions,
  runtime: InputPreparationRuntimeLike = DEFAULT_INPUT_PREPARATION_RUNTIME,
  selectedArchiveEntry?: string,
  sourceIndex = 0,
): Promise<PatchFileInstance> => {
  const resolvedRuntime = await resolveInputPreparationRuntime(runtime);
  if (!resolvedRuntime.compression.extract) throw new Error("Compression extraction is unavailable");
  const compressionFormat = getCompressionFormat(file);
  const kindFilter = role === "patch" ? { patchFilter: true } : { romFilter: true };
  if (role === "patch") {
    // Discover EVERY patch across all nested branches and (when ambiguous) prompt with a flat
    // multi-select list; a discovered leaf is returned directly. Only fall through to the generic
    // single-payload descent below when no valid patch leaf was found.
    const patchLeaf = await resolvePatchArchiveLeaf(file, options, runtime, selectedArchiveEntry, sourceIndex);
    if (patchLeaf) return patchLeaf;
  }
  const selectedEntries = normalizeSelectedEntryNames(selectedArchiveEntry ? [selectedArchiveEntry] : []);
  traceArchivePreparation(options, "input.archive.file.descent.start", {
    compressionFormat,
    file: describeArchiveFileForTrace(file),
    role,
    selectedEntries,
  });
  const result = await resolvedRuntime.compression.extract({
    descendSinglePayload: true,
    entries: selectedEntries,
    format: compressionFormat,
    options: getCompressionRuntimeOptions(options, {}, kindFilter),
    source: getCompressionRuntimeSource(file),
  });
  const output = result.output || (Array.isArray(result.outputs) ? result.outputs[0] : undefined);
  if (!output) throw new Error(`${file.fileName || "Archive"} produced no extractable ${role}`);
  const ownership = transferRetainedOutputOwnership([...result.outputs, output], [output]);
  const ownedOutput = ownership.outputs[0];
  if (!ownedOutput) {
    await ownership.cleanup();
    throw new Error(`${file.fileName || "Archive"} did not retain its selected ${role} output`);
  }
  const fileName = getBaseFileName(
    ownedOutput.fileName || file.fileName || (role === "patch" ? "patch.bin" : "rom.bin"),
  );
  let extracted: PatchFileInstance;
  try {
    extracted = await createPatchFileFromPublicOutput(ownedOutput, fileName, {
      materializeBlob: false,
      preferExternalFilePath: true,
    });
  } catch (error) {
    await ownership.cleanup();
    throw error;
  }
  extracted.fileName = fileName;
  inheritSourceIdentificationPolicy(file, extracted);
  recordExtractTime(extracted, ownedOutput.timing?.elapsedMs);
  traceArchivePreparation(options, "input.archive.file.descent.finish", {
    compressionFormat,
    fileName,
    role,
  });
  return extracted;
};

const resolveArchiveInput = async (
  file: PatchFileInstance,
  role: "rom" | "patch",
  options: InputPreparationOptions,
  runtime: InputPreparationRuntimeLike = DEFAULT_INPUT_PREPARATION_RUNTIME,
  selectedArchiveEntry?: string,
  sourceIndex = 0,
): Promise<PatchFileInstance> => {
  if (options?.input?.containerInputsEnabled === false) {
    traceArchivePreparation(options, "input.archive.resolve.skip", {
      file: describeArchiveFileForTrace(file),
      reason: "container-inputs-disabled",
      role,
      sourceIndex,
    });
    return file;
  }
  if (!isCompressionFile(file)) {
    traceArchivePreparation(options, "input.archive.resolve.skip", {
      file: describeArchiveFileForTrace(file),
      reason: "not-compression",
      role,
      sourceIndex,
    });
    return file;
  }
  return resolveArchiveInputFileByDescent(file, role, options, runtime, selectedArchiveEntry, sourceIndex);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// ts-rs maps Rust `u64` to `bigint`, but these byte counts arrive over JSON as plain numbers; coerce
// whatever the runtime delivers (number or bigint) to a finite number, defaulting to 0.
const toFiniteBytes = (value: ExtractedFileEntry["size_bytes"] | undefined): number => {
  const numeric = typeof value === "bigint" ? Number(value) : value;
  return typeof numeric === "number" && Number.isFinite(numeric) ? numeric : 0;
};

// The `extract_step` payload is typed end-to-end (Rust `ExtractStepDetails`); the wire value still
// arrives as `unknown`, so this guards shape at runtime and hands back the generated type so field
// access below is compile-checked against the Rust producer. Returns `null` for any non-`succeeded`
// step (the `running` step fires before the work and carries no outputs/time).
const readSucceededExtractStep = (progressDetails: unknown): ExtractStepDetails | null => {
  const step = isRecord(progressDetails) ? (progressDetails as { extract_step?: unknown }).extract_step : undefined;
  if (!(isRecord(step) && step.status === "succeeded" && typeof step.source_name === "string" && step.source_name)) {
    return null;
  }
  return step as unknown as ExtractStepDetails;
};

const appendDescentExtractStep = (progressDetails: unknown, steps: DescentExtractStep[], compressionFormat: string) => {
  const step = readSucceededExtractStep(progressDetails);
  if (!step) return;
  const stepOutputs = Array.isArray(step.outputs) ? step.outputs : [];
  const outputSize = stepOutputs.reduce((total, output) => total + toFiniteBytes(output?.size_bytes), 0);
  steps.push({
    depth: typeof step.depth === "number" ? step.depth : steps.length,
    format: typeof step.format === "string" && step.format ? step.format : compressionFormat,
    outDir: typeof step.out_dir === "string" ? step.out_dir : "",
    outputSize,
    source: typeof step.source === "string" ? step.source : "",
    sourceName: getBaseFileName(step.source_name),
    ...(step.extract_time_ms !== null &&
    step.extract_time_ms !== undefined &&
    Number.isFinite(Number(step.extract_time_ms))
      ? { extractTimeMs: Number(step.extract_time_ms) }
      : {}),
  });
};

const getChdMode = (assets: Array<{ discFormat?: string; kind?: string }>) => {
  const discFormats = assets.map((asset) => String(asset.discFormat || "").toLowerCase());
  return assets.some((asset) => asset.kind === "cue" || asset.kind === "gdi") ||
    discFormats.some((format) => format === "cd" || format.includes("gd"))
    ? "cd"
    : "dvd";
};

/**
 * Ingest stops waiting for identify data after a bound and reports `identifyUnavailable` (plus an
 * `identifyRetry` for the still-loading data). Carry both on the staged file so the checksum step,
 * which reuses these precomputed values, shows "unavailable" and can re-identify once data loads.
 * A file that already matched keeps its match.
 */
const markIdentifyUnavailable = (
  file: PatchFileInstance,
  ingest: { identifyRetry?: Promise<boolean>; identifyUnavailable?: string },
): void => {
  const staged = file as { identification?: ParsedIdentifyResolution };
  if (!ingest.identifyUnavailable) return;
  const identification = identificationWithUnavailableData(staged.identification, ingest.identifyUnavailable);
  if (identification?.status !== "unavailable") return;
  staged.identification = identification;
  if (ingest.identifyRetry) (file as { identifyRetry?: Promise<boolean> }).identifyRetry = ingest.identifyRetry;
};

const attachIngestAssetMetadata = (
  file: PatchFileInstance,
  asset: ParsedIngestRomAsset,
  { identifyRetry, identifyUnavailable }: IngestIdentifyState,
  fallbackChecksumMs: number,
): number => {
  if (asset.checksums && Object.keys(asset.checksums).length) {
    (file as { checksums?: typeof asset.checksums }).checksums = asset.checksums;
  }
  if (asset.checksumVariants?.length) {
    (file as { checksumVariants?: typeof asset.checksumVariants }).checksumVariants = asset.checksumVariants;
  }
  if (asset.identification) {
    (file as { identification?: typeof asset.identification }).identification = asset.identification;
  }
  markIdentifyUnavailable(file, { identifyRetry, identifyUnavailable });
  const romType = romTypeFromEmittedFile({
    discFormat: asset.discFormat,
    platform: asset.platform,
    recommendedFormat: asset.recommendedFormat,
    chdCreateMode: asset.chdCreateMode,
  });
  if (romType) (file as { romType?: typeof romType }).romType = romType;
  const checksumMs = asset.checksumMs ?? fallbackChecksumMs;
  (file as { _precomputedChecksumMs?: number })._precomputedChecksumMs = checksumMs;
  return checksumMs;
};

/** Discover a compressed archive's input assets with a SINGLE recursive ingest (classify + descend +
 * checksum): the Rust core descends nested containers, resolving one payload per level (auto-pick when
 * unambiguous, host prompt when not, plus the multi-track CHD CD split-bin prompt), and returns the
 * bottom leaf output(s) with checksums. Builds rom assets, or a cue group when the leaf is a CD image
 * (cue + tracks). */
const resolveArchiveInputAssetsByDescent = async (
  archiveFile: PatchFileInstance,
  options: ApplyWorkflowOptions | undefined,
  sourceIndex: number,
  runtime: InputPreparationRuntimeLike = DEFAULT_INPUT_PREPARATION_RUNTIME,
  selectedInputEntryName?: string,
  companionFiles?: File[],
): Promise<InputAsset[]> => {
  const resolvedRuntime = await resolveInputPreparationRuntime(runtime);
  if (!resolvedRuntime.ingest?.run) throw new Error("Ingest runtime is unavailable");
  const compressionFormat = getCompressionFormat(archiveFile);
  // A resolved keep-one selection pins the payload; otherwise ingest auto-picks a single logical
  // payload (a loose bin+cue/gdi disc stays whole) or prompts the host. Multi-track CHD CD split-bin
  // is decided by ingest's own host prompt - no pre-resolution here.
  const select = normalizeSelectedEntryNames(selectedInputEntryName ? [selectedInputEntryName] : []);
  traceArchivePreparation(options, "input.archive.descent.start", {
    compressionFormat,
    file: describeArchiveFileForTrace(archiveFile),
    selectedEntries: select,
    sourceIndex,
  });
  // Capture each `extract-step` ingest emits (one per descended level) for the extraction-tree UI.
  // Each step carries its full `source` path and the `out_dir` it extracted into; the UI relativizes
  // each level's source against the longest matching `out_dir` to show the path inside its parent.
  const steps: DescentExtractStep[] = [];
  const {
    identifyRetry,
    identifyUnavailable,
    result: ingestResult,
    outputs,
    patchOutputs,
  } = await resolvedRuntime.ingest.run({
    companionFiles,
    fileName: archiveFile.fileName,
    identify: shouldIdentifySource(archiveFile),
    threads: options?.workers?.threads,
    source: companionFiles?.length ? getArchiveFileBackedSource(archiveFile) : getCompressionRuntimeSource(archiveFile),
    ...(select.length ? { select } : {}),
    logLevel: options?.logging?.level,
    onLog: options?.onLog,
    onProgress: (progress) => {
      const details = isRecord(progress) ? (progress as { details?: unknown }).details : undefined;
      appendDescentExtractStep(details, steps, compressionFormat);
      options?.onProgress?.(progress as never);
    },
    ...(options?.signal ? { signal: options.signal } : {}),
  });
  if (compressionFormat === "chd") {
    const chdMode = getChdMode(ingestResult.assets);
    options?.onProgress?.({
      details: { chdMode },
      label: `Extracting ${archiveFile.fileName || "CHD"}...`,
      percent: null,
      stage: "decompress",
    } as never);
    traceArchivePreparation(options, "input.archive.chd-mode", { chdMode, sourceIndex });
  }
  return buildIngestInputAssets(archiveFile, options, sourceIndex, compressionFormat, steps, {
    identifyRetry,
    identifyUnavailable,
    result: ingestResult,
    outputs,
    patchOutputs,
  });
};

type IngestOutputs = Pick<
  Awaited<ReturnType<NonNullable<NonNullable<WorkflowRuntime["ingest"]>["run"]>>>,
  "result" | "outputs" | "patchOutputs" | "identifyRetry" | "identifyUnavailable"
>;

/** Fail an ingest that extracted no ROM payload. Tell the host when the archive holds only patches. */
const rejectIngestWithoutRomPayload = (
  archiveFile: PatchFileInstance,
  options: InputPreparationOptions,
  sourceIndex: number,
  patchOutputCount: number,
): never => {
  // A nested patch-only weave can default to the ROM bucket before descent
  // reveals its leaves. Reclassify and abort ROM staging so it releases OPFS
  // handles before the patch bucket stages the same file.
  if (patchOutputCount) {
    options?.onProgress?.({ details: { probe_manifest: { is_rom: false } } } as never);
    traceArchivePreparation(options, "input.archive.descent.reclassify-patch-only", {
      file: describeArchiveFileForTrace(archiveFile),
      patchOutputCount,
      sourceIndex,
    });
    throw new RomWeaverError(
      "INVALID_INPUT",
      `${archiveFile.fileName || "Archive"} is a patch-only weave; re-homing it to the patch list`,
      { details: { reclassifiedToPatch: true } },
    );
  }
  throw new Error(`${archiveFile.fileName || "Archive"} produced no extractable payload`);
};

type IngestIdentifyState = Pick<IngestOutputs, "identifyRetry" | "identifyUnavailable">;

const describeIngestLeafMetadata = (
  member: string | undefined,
  ingestAsset: ParsedIngestRomAsset | undefined,
): Record<string, unknown> => ({
  ...(member ? { member } : {}),
  ...(ingestAsset?.discFormat ? { format: ingestAsset.discFormat } : {}),
  ...(ingestAsset?.chdCreateMode ? { chdCreateMode: ingestAsset.chdCreateMode } : {}),
  ...(ingestAsset?.discGroupId ? { discGroupId: ingestAsset.discGroupId } : {}),
  ...(ingestAsset?.trackNumber === undefined ? {} : { trackNumber: ingestAsset.trackNumber }),
});

const createIngestLeafFile = async ({
  archiveFile,
  identifyState,
  index,
  ingestAsset,
  output,
}: {
  archiveFile: PatchFileInstance;
  identifyState: IngestIdentifyState;
  index: number;
  ingestAsset: ParsedIngestRomAsset | undefined;
  output: IngestOutputs["outputs"][number];
}): Promise<PatchFileInstance> => {
  const fileName = getBaseFileName(output.fileName || `payload-${index + 1}.bin`);
  // Sheet sidecars (cue/gdi) are read as text below, so materialize their bytes
  // for synchronous read; tracks stay path-backed.
  const shouldMaterializeForSyncRead = isCueEntryFileName(fileName) || isGdiEntryFileName(fileName);
  const file = await createPatchFileFromPublicOutput(output, fileName, {
    materializeBlob: shouldMaterializeForSyncRead,
    preferExternalFilePath: !shouldMaterializeForSyncRead,
  });
  file.fileName = fileName;
  inheritSourceIdentificationPolicy(archiveFile, file);
  // The CHD recompress path keys off the disc format; ingest reports each leaf's optical medium.
  const discFormat = ingestAsset?.discFormat;
  const member = output.fileName?.trim();
  if (member || discFormat || ingestAsset?.discGroupId || ingestAsset?.trackNumber !== undefined)
    file.metadata = { ...file.metadata, ...describeIngestLeafMetadata(member, ingestAsset) };
  const identification = ingestAsset?.identification;
  if (identification)
    (file as typeof file & { identification?: typeof identification }).identification = identification;
  markIdentifyUnavailable(file, identifyState);
  return file;
};

/** Group a disc's tracks under the cue and/or gdi sheet that describes them. At least one sheet is present. */
const buildDiscGroupAssets = ({
  compressionFormat,
  cueFile,
  gdiFile,
  sourceIndex,
  trackFiles,
}: {
  compressionFormat: string;
  cueFile: PatchFileInstance | undefined;
  gdiFile: PatchFileInstance | undefined;
  sourceIndex: number;
  trackFiles: PatchFileInstance[];
}): InputAsset[] => {
  // Prefer the sheet text Rust extract folded into the output (`attach_disc_group_details`); only
  // fall back to reading + decoding the extracted sheet when it is absent (e.g. a non-libarchive
  // container that does not carry it).
  const cueText = cueFile ? (cueFile.metadata?.cueText ?? decodeUtf8(getPatchFileBytes(cueFile))) : undefined;
  const gdiText = gdiFile ? (gdiFile.metadata?.gdiText ?? decodeUtf8(getPatchFileBytes(gdiFile))) : undefined;
  const primarySheet = cueFile ?? (gdiFile as PatchFileInstance);
  const groupId = makeInputId(sourceIndex, primarySheet.fileName, normalizeArchiveEntryName, "-group");
  const splitBinAvailable = cueText ? compressionFormat === "chd" && parseCueFile(cueText).tracks.length > 1 : true;
  const assets: InputAsset[] = trackFiles.map((trackFile) =>
    makeTrackAsset(
      makeInputId(sourceIndex, trackFile.fileName, normalizeArchiveEntryName),
      trackFile.fileName,
      trackFile,
      groupId,
      {
        member:
          typeof (trackFile.metadata as { member?: unknown } | undefined)?.member === "string"
            ? (trackFile.metadata as { member: string }).member
            : trackFile.fileName,
        patchable: true,
        trackNumber:
          typeof (trackFile.metadata as { trackNumber?: unknown } | undefined)?.trackNumber === "number"
            ? (trackFile.metadata as { trackNumber: number }).trackNumber
            : undefined,
      },
      { cueText, gdiText, splitBinAvailable },
    ),
  );
  if (cueFile && cueText !== undefined) {
    assets.push(makeCueAsset(`${groupId}-cue`, cueFile.fileName, cueFile, groupId, cueText));
  }
  if (gdiFile && gdiText !== undefined) {
    assets.push(makeGdiAsset(`${groupId}-gdi`, gdiFile.fileName, gdiFile, groupId, gdiText));
  }
  return assets;
};

const attachSidecarPatches = async (
  asset: InputAsset,
  {
    archiveFile,
    options,
    patchOutputs,
    patches,
    sourceIndex,
    steps,
  }: {
    archiveFile: PatchFileInstance;
    options: InputPreparationOptions;
    patchOutputs: IngestOutputs["patchOutputs"];
    patches: IngestOutputs["result"]["patches"];
    sourceIndex: number;
    steps: DescentExtractStep[];
  },
): Promise<void> => {
  const extractElapsedMs = steps.reduce(
    (total, step) => (typeof step.extractTimeMs === "number" ? total + step.extractTimeMs : total),
    0,
  );
  const sidecarLeaves = await buildPatchArchiveLeaves(
    archiveFile,
    patches,
    patchOutputs,
    extractElapsedMs || undefined,
    options,
    sourceIndex,
  );
  if (sidecarLeaves.length) {
    asset.sidecarPatches = sidecarLeaves.map((leaf) => ({
      file: leaf.file,
      parentCompressions: leaf.parentCompressions,
      ...(typeof leaf.sidecarOrder === "number" ? { sidecarOrder: leaf.sidecarOrder } : {}),
      ...(leaf.archivePath ? { archivePath: leaf.archivePath } : {}),
    }));
    traceArchivePreparation(options, "input.archive.descent.sidecar-patches", {
      count: sidecarLeaves.length,
      file: describeArchiveFileForTrace(archiveFile),
      names: sidecarLeaves.map((leaf) => leaf.file.fileName),
      sourceIndex,
    });
  }
};

const buildIngestInputAssets = async (
  archiveFile: PatchFileInstance,
  options: InputPreparationOptions,
  sourceIndex: number,
  compressionFormat: string,
  steps: DescentExtractStep[],
  { identifyRetry, identifyUnavailable, result: ingestResult, outputs, patchOutputs }: IngestOutputs,
): Promise<InputAsset[]> => {
  if (!outputs.length) {
    return rejectIngestWithoutRomPayload(archiveFile, options, sourceIndex, patchOutputs.length);
  }
  const files = await Promise.all(
    outputs.map((output, index) =>
      createIngestLeafFile({
        archiveFile,
        identifyState: { identifyRetry, identifyUnavailable },
        index,
        ingestAsset: ingestResult.assets[index],
        output,
      }),
    ),
  );
  traceArchivePreparation(options, "input.archive.descent.finish", {
    compressionFormat,
    outputCount: files.length,
    outputNames: files.map((file) => file.fileName),
    sourceIndex,
  });
  // A CD ships a `.cue`, a GD-ROM a `.gdi`, and some discs carry both; either (or
  // both) sheet marks a single multi-track disc whose tracks group under it. The
  // sheets are non-patchable sidecars carried alongside their tracks.
  const cueFile = files.find((file) => isCueEntryFileName(file.fileName));
  const gdiFile = files.find((file) => isGdiEntryFileName(file.fileName));
  const sheetFiles = files.filter((file) => file === cueFile || file === gdiFile);
  const trackFiles = files.filter((file) => !sheetFiles.includes(file));
  const assets: InputAsset[] =
    sheetFiles.length && trackFiles.length
      ? buildDiscGroupAssets({ compressionFormat, cueFile, gdiFile, sourceIndex, trackFiles })
      : files.map((file) => makeRomAsset(makeInputId(sourceIndex, file.fileName, normalizeArchiveEntryName), file));
  // Harvest the sidecar patches this same ingest pass already extracted (a mixed ROM+patch archive),
  // so the host never re-scans the archive to discover them. The descriptors carry the name-match
  // (`sidecarOrder`) and the leaves are already materialized into `patchOutputs`. Attach to the primary
  // asset; the decompression loop carries them forward to the finalized input.
  if (ingestResult.patches.length && patchOutputs.length && assets[0]) {
    await attachSidecarPatches(assets[0], {
      archiveFile,
      options,
      patchOutputs,
      patches: ingestResult.patches,
      sourceIndex,
      steps,
    });
  }
  const parentCompressions = buildDescentParentCompressions({ archiveFile, files, outputs, steps });
  if (!sheetFiles.length && assets.length > 1 && steps.length > 1) {
    assets.forEach((asset, index) => {
      const output = outputs[index];
      if (!output) return;
      asset.archiveChain = buildDescentParentCompressions({
        archiveFile,
        files: [asset.file],
        outputs: [output],
        steps,
      });
    });
  }
  return attachInputPreparationMetrics(assets, {
    sourceSize: archiveFile.fileSize,
    wasDecompressed: true,
    ...(parentCompressions.length ? { parentCompressions } : {}),
  });
};

const resolveArchiveInputAssets = async (
  archiveFile: PatchFileInstance,
  options: ApplyWorkflowOptions | undefined,
  sourceIndex: number,
  runtime: InputPreparationRuntimeLike = DEFAULT_INPUT_PREPARATION_RUNTIME,
  selectedInputEntryName?: string,
  companionFiles?: File[],
): Promise<InputAsset[]> => {
  if (options?.input?.containerInputsEnabled === false) {
    traceArchivePreparation(options, "input.archive.assets.skip", {
      file: describeArchiveFileForTrace(archiveFile),
      reason: "container-inputs-disabled",
      selectedInputEntryName: selectedInputEntryName || "",
      sourceIndex,
    });
    return [];
  }
  if (!(isCompressionFile(archiveFile) || isNfsPartName(archiveFile.fileName))) {
    traceArchivePreparation(options, "input.archive.assets.skip", {
      file: describeArchiveFileForTrace(archiveFile),
      reason: "not-compression",
      selectedInputEntryName: selectedInputEntryName || "",
      sourceIndex,
    });
    return [];
  }
  return resolveArchiveInputAssetsByDescent(
    archiveFile,
    options,
    sourceIndex,
    runtime,
    selectedInputEntryName,
    companionFiles,
  );
};

const disposeIngestOutputs = ({ outputs, patchOutputs }: IngestOutputs) =>
  Promise.all(
    [...outputs, ...patchOutputs].map((output) =>
      Promise.resolve()
        .then(() => output.dispose())
        .catch(() => undefined),
    ),
  );

/** Checksum an image's own bytes, without extracting it, and store the result on the file. */
const attachRawImageChecksums = async (
  file: PatchFileInstance,
  options: ApplyWorkflowOptions | undefined,
  runtime: Awaited<ReturnType<typeof resolveInputPreparationRuntime>>,
): Promise<void> => {
  throwIfAborted(options?.signal);
  if (!runtime.checksum) throw new Error("The checksum runtime is unavailable");
  const checksumStartedAt = Date.now();
  const raw = await runtime.checksum.run({
    algorithms: [...STANDARD_CHECKSUM_ALGORITHMS],
    autoExtract: false,
    fileName: file.fileName,
    source: getCompressionRuntimeSource(file),
    threads: options?.workers?.threads,
    logLevel: options?.logging?.level,
    onLog: options?.onLog,
    onProgress: (progress) =>
      options?.onProgress?.({
        ...progress,
        stage: "input",
        label: progress.label || progress.message || file.fileName,
      }),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
  throwIfAborted(options?.signal);
  // The raw bytes skip the ingest outputs that carry the platform, so tag it here: it keeps CHD out of
  // the output formats of an XISO that the engine cannot store as CHD.
  const romType = romTypeFromEmittedFile({ platform: XBOX_PLATFORM });
  Object.assign(file, {
    checksums: raw.checksums,
    checksumVariants: raw.variants,
    ...(romType ? { romType } : {}),
    _precomputedChecksumMs: Date.now() - checksumStartedAt,
  });
};

/** Rethrow a cancelled ingest; any other failure is traced and leaves the file unclassified. */
const reportUnclassifiedIngestFailure = (
  error: unknown,
  file: PatchFileInstance,
  options: ApplyWorkflowOptions | undefined,
): void => {
  if (toRomWeaverError(error).code === "CANCELLED") throw error;
  throwIfAborted(options?.signal);
  traceArchivePreparation(options, "input.archive.bare-rom.ingest-failed", {
    error: error instanceof Error ? error.message : String(error),
    file: describeArchiveFileForTrace(file),
  });
};

/** Store the metadata of an uncompressed ROM, which ingest read without producing an output. */
const attachBareRomIngest = (
  file: PatchFileInstance,
  asset: ParsedIngestRomAsset,
  {
    fallbackChecksumMs,
    identifyState,
    options,
  }: {
    fallbackChecksumMs: number;
    identifyState: IngestIdentifyState;
    options: ApplyWorkflowOptions | undefined;
  },
): void => {
  const checksumMs = attachIngestAssetMetadata(file, asset, identifyState, fallbackChecksumMs);
  traceArchivePreparation(options, "input.archive.bare-rom.ingest", {
    checksumMs,
    checksumMsSource: asset.checksumMs === undefined ? "js-fallback" : "rust",
    file: describeArchiveFileForTrace(file),
    hasChecksums: !!asset.checksums,
    platform: asset.platform || "",
    variantCount: asset.checksumVariants?.length ?? 0,
  });
};

/** Ingest MUST supply both the selected payload and its metadata when synchronous classification misses a container. */
const resolveUnclassifiedInputAssets = async (
  file: PatchFileInstance,
  options: ApplyWorkflowOptions | undefined,
  runtime: InputPreparationRuntimeLike = DEFAULT_INPUT_PREPARATION_RUNTIME,
  sourceIndex = 0,
  selectedInputEntryName?: string,
): Promise<InputAsset[] | undefined> => {
  // Already precomputed (e.g. an archive leaf) - nothing to do.
  if ((file as { checksums?: unknown }).checksums) return;
  const resolvedRuntime = await resolveInputPreparationRuntime(runtime);
  if (!resolvedRuntime.ingest?.run) return;
  let firstProgressAt = 0;
  const startedAt = Date.now();
  const steps: DescentExtractStep[] = [];
  let ingested: IngestOutputs;
  try {
    ingested = await resolvedRuntime.ingest.run({
      fileName: file.fileName,
      identify: shouldIdentifySource(file),
      threads: options?.workers?.threads,
      ...(selectedInputEntryName ? { select: [selectedInputEntryName] } : {}),
      logLevel: options?.logging?.level,
      onLog: options?.onLog,
      onProgress: (progress) => {
        if (!firstProgressAt) firstProgressAt = Date.now();
        const details = isRecord(progress) ? (progress as { details?: unknown }).details : undefined;
        appendDescentExtractStep(details, steps, "compression");
        options?.onProgress?.(progress as never);
      },
      source: getCompressionRuntimeSource(file),
      ...(options?.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    reportUnclassifiedIngestFailure(error, file, options);
    return;
  }
  // XISO MUST retain raw bytes: Rust Apply and nested extraction skip its image rebuild.
  if (steps[0]?.format === "xiso") {
    await disposeIngestOutputs(ingested);
    await attachRawImageChecksums(file, options, resolvedRuntime);
    return;
  }
  if (ingested.outputs.length) {
    try {
      return await buildIngestInputAssets(
        file,
        options,
        sourceIndex,
        steps[0]?.format || "compression",
        steps,
        ingested,
      );
    } catch (error) {
      await disposeIngestOutputs(ingested);
      throw error;
    }
  }
  const { identifyRetry, identifyUnavailable, result } = ingested;
  const asset = result.isRom ? result.assets[0] : undefined;
  if (!asset?.copiedInPlace) return;
  attachBareRomIngest(file, asset, {
    fallbackChecksumMs: Date.now() - (firstProgressAt || startedAt),
    identifyState: { identifyRetry, identifyUnavailable },
    options,
  });
  return undefined;
};

// Shared low-level archive primitives consumed by the sibling modules split out of this orchestrator
// (input-archive-patch-leaves). Not part of the public input-preparation surface - internal to the
// input-archive cluster.
export type { InputPreparationOptions, InputPreparationRuntimeLike };
export {
  attachIngestAssetMetadata,
  resolveUnclassifiedInputAssets,
  describeArchiveFileForTrace,
  getCompressionFormat,
  getCompressionRuntimeSource,
  getPatchLeafFileForSelection,
  getPatchLeafParentCompressionsForSelection,
  isCompressionFile,
  listDroppedArchiveEntryNames,
  probeDroppedInputKind,
  resolveArchiveInput,
  resolveArchiveInputAssets,
  traceArchivePreparation,
};
