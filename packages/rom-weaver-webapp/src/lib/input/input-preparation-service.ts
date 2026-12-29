import { normalizeVirtualFileName } from "../../workers/protocol/browser-opfs-source-ref.ts";
import {
  getNamedSource,
  getNamedSourceSize as getBinarySourceSize,
  getNamedSourceFileName,
  getNamedSourcePath,
} from "../../storage/shared/binary/source-file-utils.ts";
import { isBinaryObjectLike } from "../../storage/shared/binary/source-shared.ts";
import type { RomTypeTag } from "../../types/checksum.ts";
import type { ParsedIngestRomAsset } from "../../types/ingest.ts";
import type { CandidateSelectionRequest, SelectionFileCandidate } from "../../types/selection.ts";
import type { SourceRef } from "../../types/source.ts";
import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import type { ApplyWorkflowOptions, CreateWorkflowOptions } from "../../types/workflow-runtime-types.ts";
import { ROM_WEAVER_CONTAINER_FORMATS } from "../../wasm/generated/rom-weaver-format-metadata.ts";
import { getArchiveMagicType, getArchiveType, MAGIC_SIGNATURES } from "../../workers/protocol/archive-shared-utils.ts";
import type { PatchFileInstance } from "../../workers/protocol/patch-engine.ts";
import { ROM_SPECIFIC_DECOMPRESSION_INPUT_EXTENSIONS } from "../compression/rom-specific-format-support.ts";
import { inheritIngestPatchRequirements } from "../apply/patch-apply-service.ts";
import { emitTraceLog } from "../logging.ts";
import { getFileNameExtension, hasConventionalFileNameExtension, replaceFileNameExtension } from "../path-utils.ts";
import { isCueEntryFileName, isGdiEntryFileName, parseCueFileReferences, parseGdiFileReferences } from "./archive.ts";
import {
  attachPatchFileSourceRef,
  createBlobBackedPatchFile,
  createLazyExternalPatchFile,
  createLazyPatchFile,
  createPatchFile,
  createSourceAccessFromSource,
  decodeUtf8,
  getPatchFileBytes,
  readPathSourcePrefix,
} from "./binary-service.ts";
import { inheritSourceIdentificationPolicy, shouldIdentifySource } from "./input-identification-policy.ts";
import { chdCodecModeFromCreateMode } from "./rom-specific-file-utils.ts";
import { getWeaveRomProvenance } from "./weave-rom-provenance.ts";
import {
  attachInputPreparationMetrics,
  getInputPreparationMetrics,
  type InputAsset,
  makeCueAsset,
  makeGdiAsset,
  makeInputCandidateGroup,
  makeInputId,
  makeMissingReferenceWarnings,
  makeRomAsset,
  makeTrackAsset,
} from "./input-assets.ts";
import {
  type PreparedInputFileResult,
  resolveCompressedInputAssets,
  resolveCompressedInputFile,
} from "./input-decompression.ts";
import {
  attachIngestAssetMetadata,
  getPatchLeafFileForSelection,
  getPatchLeafParentCompressionsForSelection,
  resolveArchiveInputAssets,
} from "./input-preparation-archive.ts";
import { getBaseFileName, normalizeArchiveEntryName } from "./path-utils.ts";
import { groupNfsFiles, isNfsPartName } from "./nfs-inputs.ts";

type InputPreparationOptions = ApplyWorkflowOptions | CreateWorkflowOptions | undefined;
type InputPreparationRuntime = Pick<WorkflowRuntime, "name"> & {
  compression?: WorkflowRuntime["compression"];
  ingest?: WorkflowRuntime["ingest"];
  sidecars: {
    read?: (sourcePath: string, referencedName: string) => Promise<SourceRef>;
  };
  workerIo?: WorkflowRuntime["workerIo"];
};

const ROM_SPECIFIC_DECOMPRESSION_EXTENSIONS = new Set(ROM_SPECIFIC_DECOMPRESSION_INPUT_EXTENSIONS);
// Rom-specific codec containers detected by their leading file magic. Sourced from
// the canonical Rust container metadata (via typegen) so the bytes never drift.
const ROM_SPECIFIC_MAGIC_PREFIXES = ROM_WEAVER_CONTAINER_FORMATS.filter((entry) => entry.magic.length > 0).map(
  (entry) => ({ extension: entry.name, magic: entry.magic }),
);
const MAX_ROM_SPECIFIC_MAGIC_PREFIX_LENGTH = Math.max(
  ...ROM_SPECIFIC_MAGIC_PREFIXES.map((entry) => entry.magic.length),
);
const MAX_ARCHIVE_MAGIC_PREFIX_LENGTH = Math.max(
  ...MAGIC_SIGNATURES.map((entry) => (entry.offset || 0) + entry.bytes.length),
);
const MAX_LAZY_BROWSER_PREFIX_LENGTH = Math.max(
  1024,
  MAX_ROM_SPECIFIC_MAGIC_PREFIX_LENGTH,
  MAX_ARCHIVE_MAGIC_PREFIX_LENGTH,
);

type LazyBrowserSource = {
  blob: Blob;
  fileHandle?: FileSystemFileHandle | null;
  fileName: string;
};

const getPreparationSourceKind = (source: unknown) => {
  if (typeof File !== "undefined" && source instanceof File) return "file";
  if (typeof Blob !== "undefined" && source instanceof Blob) return "blob";
  if (
    source &&
    typeof source === "object" &&
    "getFile" in source &&
    typeof (source as { getFile?: unknown }).getFile === "function"
  )
    return "file-handle";
  if (source instanceof Uint8Array) return "uint8array";
  if (source instanceof ArrayBuffer) return "arraybuffer";
  if (typeof source === "string") return "path-string";
  if (source && typeof source === "object") return "object";
  return typeof source;
};

const summarizePreparationSource = (source: SourceRef, fallbackFileName: string) => ({
  fileName: getNamedSourceFileName(source, { fallback: fallbackFileName }) || fallbackFileName,
  kind: getPreparationSourceKind(source),
  path: getNamedSourcePath(source as Parameters<typeof getNamedSourcePath>[0]) || "",
  size: getBinarySourceSize(source as Parameters<typeof getBinarySourceSize>[0]) ?? undefined,
});

const emitInputPreparationTrace = (
  options: InputPreparationOptions,
  message: string,
  details: Record<string, unknown> = {},
) => {
  emitTraceLog(
    {
      logLevel: options?.logging?.level,
      namespace: "workflow:input-preparation",
      onLog: options?.onLog,
    },
    message,
    details,
  );
};

const getFileExtension = (fileName: string | undefined) => getFileNameExtension(fileName);

const getRomSpecificMagicExtension = (bytes: Uint8Array) => {
  for (const entry of ROM_SPECIFIC_MAGIC_PREFIXES) {
    if (bytes.length >= entry.magic.length && entry.magic.every((value, index) => bytes[index] === value))
      return entry.extension;
  }
  return null;
};

const replaceFileExtension = (fileName: string, extension: string) => replaceFileNameExtension(fileName, extension);

const blobPrefixes = new WeakMap<Blob, Uint8Array>();

const readBlobPrefix = async (blob: Blob, length: number) => {
  const cached = blobPrefixes.get(blob);
  if (cached && cached.byteLength >= Math.min(length, blob.size)) return cached.subarray(0, length);
  const buffer = await blob.slice(0, length).arrayBuffer();
  const prefix = new Uint8Array(buffer, 0, Math.min(length, buffer.byteLength));
  blobPrefixes.set(blob, prefix);
  return prefix;
};

/** Decide a source whose bytes are an archive although its name does not say so. */
const resolveArchiveMagicSource = (
  source: LazyBrowserSource,
  archiveMagicType: string,
  options: InputPreparationOptions,
): LazyBrowserSource | null => {
  const { fileName } = source;
  // An extension-less container (a gzip named `game`) is classified by name, so give it the extension
  // its signature proves; staging then extracts it like `game.gz`. Types without a recognised
  // archive extension stay rejected.
  const magicFileName = `${fileName}.${archiveMagicType}`;
  if (getArchiveType({ fileName: magicFileName }) && !hasConventionalFileNameExtension(fileName)) {
    emitInputPreparationTrace(options, "lazy browser source accepted by archive magic", {
      archiveMagicType,
      fileName,
      magicFileName,
    });
    return { ...source, fileName: magicFileName };
  }
  emitInputPreparationTrace(options, "lazy browser source rejected", {
    archiveMagicType,
    fileName,
    reason: "archive-magic-without-extension",
  });
  return null;
};

const getLazyBrowserSource = async (
  source: SourceRef,
  fallbackFileName: string,
  options: InputPreparationOptions,
): Promise<LazyBrowserSource | null> => {
  emitInputPreparationTrace(options, "lazy browser source check start", {
    source: summarizePreparationSource(source, fallbackFileName),
  });
  if (typeof Blob === "undefined") return null;
  const sourceAccess = createSourceAccessFromSource(source, fallbackFileName);
  const fileName = sourceAccess.fileName || fallbackFileName;
  const fileHandle = sourceAccess.getFileHandle();
  let blob = sourceAccess.getBlob();
  emitInputPreparationTrace(options, "lazy browser source access resolved", {
    fileName,
    hasBlob: !!blob,
    hasFileHandle: !!fileHandle,
    size: sourceAccess.size ?? undefined,
  });
  if (!blob && fileHandle) blob = await fileHandle.getFile();
  if (!blob) {
    emitInputPreparationTrace(options, "lazy browser source unavailable", {
      fileName,
      reason: "no-blob",
    });
    return null;
  }
  emitInputPreparationTrace(options, "lazy browser source read disc header start", {
    fileName,
    prefixLength: MAX_ROM_SPECIFIC_MAGIC_PREFIX_LENGTH,
    size: blob.size,
  });
  const romSpecificHeader = await readBlobPrefix(blob, MAX_ROM_SPECIFIC_MAGIC_PREFIX_LENGTH);
  emitInputPreparationTrace(options, "lazy browser source read disc header finish", {
    fileName,
    readBytes: romSpecificHeader.byteLength,
  });
  if (ROM_SPECIFIC_DECOMPRESSION_EXTENSIONS.has(getFileExtension(fileName))) {
    emitInputPreparationTrace(options, "lazy browser source accepted by extension", {
      fileName,
    });
    return { blob, fileHandle, fileName };
  }
  const magicExtension = getRomSpecificMagicExtension(romSpecificHeader);
  if (magicExtension) {
    const magicFileName = replaceFileExtension(fileName, magicExtension);
    emitInputPreparationTrace(options, "lazy browser source accepted by magic", {
      fileName,
      magicExtension,
      magicFileName,
    });
    return { blob, fileHandle, fileName: magicFileName };
  }
  if (isCueEntryFileName(fileName)) {
    emitInputPreparationTrace(options, "lazy browser source rejected", {
      fileName,
      reason: "cue-input",
    });
    return null;
  }
  emitInputPreparationTrace(options, "lazy browser source read archive header start", {
    fileName,
    prefixLength: MAX_LAZY_BROWSER_PREFIX_LENGTH,
  });
  const archiveHeader =
    MAX_LAZY_BROWSER_PREFIX_LENGTH > romSpecificHeader.byteLength
      ? await readBlobPrefix(blob, MAX_LAZY_BROWSER_PREFIX_LENGTH)
      : romSpecificHeader;
  const archiveMagicType = getArchiveMagicType(archiveHeader);
  emitInputPreparationTrace(options, "lazy browser source read archive header finish", {
    archiveMagicType: archiveMagicType || "",
    fileName,
    readBytes: archiveHeader.byteLength,
  });
  if (archiveMagicType && !getArchiveType({ fileName })) {
    return resolveArchiveMagicSource({ blob, fileHandle, fileName }, archiveMagicType, options);
  }
  emitInputPreparationTrace(options, "lazy browser source accepted", {
    fileName,
  });
  return { blob, fileHandle, fileName };
};

// Keep Blob-, handle-, and path-backed inputs lazy to avoid materializing an entire ROM on the UI thread.
const createInputPreparationPatchFile = async (
  source: SourceRef,
  fallbackFileName: string,
  role: "patch" | "rom",
  options: InputPreparationOptions,
): Promise<PatchFileInstance> => {
  emitInputPreparationTrace(options, "create patch file start", {
    fallbackFileName,
    role,
    source: summarizePreparationSource(source, fallbackFileName),
  });
  const sourceAccess = createSourceAccessFromSource(source, fallbackFileName);
  let sourceFileName = sourceAccess.fileName || fallbackFileName;
  const sourcePath =
    getNamedSourcePath(source as Parameters<typeof getNamedSourcePath>[0]) || sourceAccess.getFilePath();
  if (sourcePath) {
    if (!ROM_SPECIFIC_DECOMPRESSION_EXTENSIONS.has(getFileExtension(sourceFileName))) {
      const header = await readPathSourcePrefix(sourcePath, MAX_ROM_SPECIFIC_MAGIC_PREFIX_LENGTH, source);
      const magicExtension = getRomSpecificMagicExtension(header);
      if (magicExtension) sourceFileName = replaceFileExtension(sourceFileName, magicExtension);
    }
    emitInputPreparationTrace(options, "create patch file lazy external source", {
      fileName: sourceFileName,
      role,
      size: sourceAccess.size ?? undefined,
      sourcePath,
    });
    const file = createLazyExternalPatchFile(sourceFileName, {
      filePath: sourcePath,
      size: sourceAccess.size ?? undefined,
    });
    const externalSource = sourceAccess.getExternalSource();
    if (externalSource) attachPatchFileSourceRef(file, { ...externalSource, fileName: sourceFileName });
    inheritIngestPatchRequirements(source, file);
    inheritSourceIdentificationPolicy(source, file);
    return file;
  }

  const lazyBrowserSource = await getLazyBrowserSource(source, fallbackFileName, options);
  if (lazyBrowserSource) {
    emitInputPreparationTrace(options, "create patch file lazy source", {
      fileName: lazyBrowserSource.fileName,
      role,
      size: lazyBrowserSource.blob.size,
    });
    const file = await createBlobBackedPatchFile(
      lazyBrowserSource.blob,
      lazyBrowserSource.fileName,
      undefined,
      lazyBrowserSource.fileHandle,
      { materialize: false },
    );
    inheritIngestPatchRequirements(source, file);
    inheritSourceIdentificationPolicy(source, file);
    return file;
  }

  emitInputPreparationTrace(options, "create patch file failed", {
    fileName: sourceFileName,
    reason: "no-path-backed-source",
    role,
  });
  throw new Error(`${sourceFileName} must be OPFS/VFS path-backed in browser workflows`);
};

const reportInputCandidates = (options: InputPreparationOptions, request: CandidateSelectionRequest) => {
  if (typeof options?.onCandidatesFound === "function") options.onCandidatesFound(request);
};

const makeCueSelectionCandidate = (fileName: string, groupId: string, size?: number): SelectionFileCandidate => ({
  fileName,
  id: `${groupId}-cue`,
  kind: "cue",
  parentCandidateId: groupId,
  patchable: false,
  selectable: false,
  size,
  type: "file",
});

const makeAssetSelectionCandidate = (asset: InputAsset): SelectionFileCandidate => ({
  fileName: asset.fileName,
  id: asset.id,
  kind: asset.kind,
  parentCandidateId: asset.groupId,
  patchable: asset.patchable,
  selectable: asset.patchable,
  size: asset.size,
  type: "file",
});

const makeMissingTrackSelectionCandidate = (
  sourceIndex: number,
  fileName: string,
  groupId: string,
  patchable?: boolean,
): SelectionFileCandidate => ({
  fileName,
  id: makeInputId(sourceIndex, fileName, normalizeArchiveEntryName),
  kind: "track",
  parentCandidateId: groupId,
  patchable,
  reason: "Missing referenced file",
  selectable: false,
  type: "file",
});

const reportCueInputCandidates = ({
  candidates,
  cueFileName,
  groupId,
  missingReferences,
  options,
  patchable,
  sourceName,
  trackFileNames,
}: {
  candidates: SelectionFileCandidate[];
  cueFileName: string;
  groupId: string;
  missingReferences: string[];
  options: InputPreparationOptions;
  patchable: boolean;
  sourceName?: string;
  trackFileNames: string[];
}) => {
  reportInputCandidates(options, {
    candidates: [
      ...candidates,
      makeInputCandidateGroup({
        cueFileName,
        groupId,
        missingReferences,
        patchable,
        trackFileNames,
      }),
    ],
    role: "input",
    sourceName: sourceName || cueFileName,
    warnings: makeMissingReferenceWarnings(cueFileName, missingReferences),
  });
};

const applyDiscFormat = (
  assets: InputAsset[],
  format: ParsedIngestRomAsset["discFormat"],
  chdCreateMode: ParsedIngestRomAsset["chdCreateMode"],
): void => {
  for (const asset of assets)
    asset.file.metadata = {
      ...asset.file.metadata,
      format,
      ...(chdCreateMode ? { chdCreateMode } : {}),
    };
};

const ingestDiscInputAssets = async (
  assets: InputAsset[],
  source: SourceRef,
  companionFiles: File[],
  options: InputPreparationOptions,
  runtime: InputPreparationRuntime,
): Promise<InputAsset[]> => {
  if (!runtime.ingest?.run) return assets;
  const sheet = assets.find((asset) => asset.kind === "gdi") ?? assets.find((asset) => asset.kind === "cue");
  if (!sheet) return assets;
  const identify = assets.every((asset) => shouldIdentifySource(asset.file));
  let firstProgressAt = 0;
  const startedAt = Date.now();
  const ingested = await runtime.ingest.run({
    source,
    fileName: sheet.fileName,
    companionFiles,
    identify,
    threads: options?.workers?.threads,
    logLevel: options?.logging?.level,
    onLog: options?.onLog,
    onProgress: (progress) => {
      if (!firstProgressAt) firstProgressAt = Date.now();
      options?.onProgress?.({
        ...progress,
        label: progress.label || progress.message || sheet.fileName,
        percent: progress.percent ?? null,
        stage: "input",
      });
    },
    signal: options?.signal,
  });
  try {
    const emittedByName = new Map(ingested.result.assets.map((asset) => [asset.fileName, asset]));
    const verdict = emittedByName.get(normalizeVirtualFileName(sheet.fileName));
    for (const asset of assets) {
      const emitted = emittedByName.get(normalizeVirtualFileName(asset.fileName));
      if (emitted?.copiedInPlace && (identify || !shouldIdentifySource(asset.file)))
        attachIngestAssetMetadata(asset.file, emitted, ingested, Date.now() - (firstProgressAt || startedAt));
    }
    if (verdict?.discFormat) applyDiscFormat(assets, verdict.discFormat, verdict.chdCreateMode);
    return assets;
  } finally {
    await Promise.all(
      [...ingested.outputs, ...ingested.patchOutputs].map((output) => output.dispose().catch(() => undefined)),
    );
  }
};

const resolveCueInputAssets = async (
  cueFile: PatchFileInstance,
  options: ApplyWorkflowOptions | undefined,
  sourceIndex: number,
  sourcePath: string | undefined,
  runtime: InputPreparationRuntime,
): Promise<InputAsset[]> => {
  const cueText = decodeUtf8(getPatchFileBytes(cueFile));
  const references = parseCueFileReferences(cueText);
  const groupId = makeInputId(sourceIndex, cueFile.fileName, normalizeArchiveEntryName, "-group");
  const assets: InputAsset[] = [makeCueAsset(`${groupId}-cue`, cueFile.fileName, cueFile, groupId, cueText)];
  const candidates: SelectionFileCandidate[] = [makeCueSelectionCandidate(cueFile.fileName, groupId, cueFile.fileSize)];
  const missingReferences: string[] = [];
  const readSiblingFile = runtime.sidecars.read;
  for (const reference of references) {
    try {
      if (!sourcePath) throw new Error("CUE sidecar source path is unavailable");
      if (!readSiblingFile) throw new Error("CUE sidecar file resolver is unavailable");
      const trackFile = await createPatchFile(
        await readSiblingFile(sourcePath, reference.fileName),
        getBaseFileName(reference.fileName),
      );
      const asset = makeTrackAsset(
        makeInputId(sourceIndex, reference.fileName, normalizeArchiveEntryName),
        trackFile.fileName,
        trackFile,
        groupId,
        { ...reference, member: reference.fileName },
        { cueText },
      );
      assets.push(asset);
      candidates.push(makeAssetSelectionCandidate(asset));
    } catch {
      missingReferences.push(reference.fileName);
      candidates.push(
        makeMissingTrackSelectionCandidate(sourceIndex, reference.fileName, groupId, reference.patchable),
      );
    }
  }
  reportCueInputCandidates({
    candidates,
    cueFileName: cueFile.fileName,
    groupId,
    missingReferences,
    options,
    patchable: missingReferences.length === 0 && assets.some((asset) => asset.patchable),
    trackFileNames: assets.filter((asset) => asset.kind === "track").map((asset) => asset.fileName),
  });
  if (missingReferences.length) throw new Error(`CUE file references missing file(s): ${missingReferences.join(", ")}`);
  return assets;
};

// A picked cue sheet is a File with no neighbours, even when it names an OPFS copy of itself. The grouping
// path reads the sheet and names every track that was not added with it.
const prepareLoneCueAssets = async (
  source: SourceRef,
  options: ApplyWorkflowOptions | undefined,
  runtime: InputPreparationRuntime,
): Promise<InputAsset[] | null> => {
  const fileName = getNamedSourceFileName(source);
  const isPathSource =
    !isBinaryObjectLike(getNamedSource(source as Parameters<typeof getNamedSource>[0])) &&
    !!getNamedSourcePath(source as Parameters<typeof getNamedSourcePath>[0]);
  if (!isCueEntryFileName(fileName) || isPathSource) return null;
  const assets = await prepareMultipleDirectInputAssets([source], options, runtime);
  if (!assets?.some((asset) => asset.kind === "track")) throw new Error(`${fileName} does not list any track files`);
  return assets;
};

const prepareInputAssets = async (
  source: SourceRef,
  options: ApplyWorkflowOptions | undefined,
  sourceIndex: number,
  runtime: InputPreparationRuntime,
  selectedEntryName?: string,
): Promise<InputAsset[]> => {
  emitInputPreparationTrace(options, "input.assets.prepare.start", {
    source: summarizePreparationSource(source, "input.bin"),
    sourceIndex,
  });
  const loneCueAssets = await prepareLoneCueAssets(source, options, runtime);
  if (loneCueAssets) return loneCueAssets;
  const file = await createInputPreparationPatchFile(source, "input.bin", "rom", options);
  emitInputPreparationTrace(options, "input.assets.patch-file.created", {
    fileName: file.fileName,
    filePath: file.filePath || "",
    fileSize: file.fileSize,
  });
  const sourcePath = getNamedSourcePath(source as Parameters<typeof getNamedSourcePath>[0]) || undefined;
  if (isNfsPartName(file.fileName) && options?.input?.containerInputsEnabled !== false) {
    return resolveArchiveInputAssets(file, options, sourceIndex, runtime, selectedEntryName);
  }
  if (isCueEntryFileName(file.fileName)) {
    emitInputPreparationTrace(options, "input.assets.cue.resolve.start", {
      fileName: file.fileName,
      sourcePath,
    });
    return attachInputPreparationMetrics(await resolveCueInputAssets(file, options, sourceIndex, sourcePath, runtime), {
      sourceSize: file.fileSize,
      wasDecompressed: false,
    });
  }
  emitInputPreparationTrace(options, "input.assets.compression.resolve.start", {
    fileName: file.fileName,
    fileSize: file.fileSize,
    selectedEntryName,
  });
  const assets = await resolveCompressedInputAssets(file, options, runtime, sourceIndex, selectedEntryName);
  for (const asset of assets) {
    const preparedFile = asset.file;
    const metadata = preparedFile.metadata;
    if (asset.kind !== "rom" || metadata?.mode || metadata?.cuePath || /\.(cue|gdi)$/i.test(preparedFile.fileName))
      continue;
    // The Rust ingest verdict (native `chd` auto-inference over the file's bytes) picks the DVD codec field.
    const romType = (preparedFile as { romType?: RomTypeTag }).romType;
    if (chdCodecModeFromCreateMode(romType?.chdCreateMode) !== "dvd") continue;
    asset.chdCodecMode = "dvd";
    if (assets.length !== 1) continue;
    options?.onProgress?.({
      details: { chdCodecMode: "dvd" },
      stage: "input",
      percent: null,
      label: `Prepared ${preparedFile.fileName}`,
    });
  }
  emitInputPreparationTrace(options, "input.assets.prepare.finish", {
    assetCount: assets.length,
    fileName: file.fileName,
  });
  return withWeaveRomProvenance(source, assets);
};

// A weave-supplied ROM is extracted from the weave archive out-of-band, so `resolveCompressedInputAssets`
// sees a bare file and records no extract chain. When the weave registered a breadcrumb for this source,
// attach it as the input's `parentCompressions` so the ROM card renders the same "Extract" section a
// plainly-dropped archive would - but never clobber a real chain the extract pass already recorded.
const withWeaveRomProvenance = (source: SourceRef, assets: InputAsset[]): InputAsset[] => {
  const provenance = getWeaveRomProvenance(source);
  if (!provenance?.length) return assets;
  const existing = getInputPreparationMetrics(assets);
  if (existing?.parentCompressions?.length) return assets;
  return attachInputPreparationMetrics(assets, { ...existing, parentCompressions: provenance });
};

const isSheetFileName = (fileName: string) => isCueEntryFileName(fileName) || isGdiEntryFileName(fileName);

/** The sources as one ordered NFS image, when every one of them is a part of it. */
const findCompleteNfsGroup = (sources: SourceRef[], options: ApplyWorkflowOptions | undefined) => {
  if (
    options?.input?.containerInputsEnabled === false ||
    !sources.every((source): source is File => source instanceof File)
  )
    return undefined;
  const nfsFiles = groupNfsFiles(sources);
  return nfsFiles && nfsFiles.length === sources.length ? nfsFiles : undefined;
};

type DirectSourcesByFile = Map<PatchFileInstance, { source: SourceRef | undefined; index: number }>;
type SheetTrackReference = ReturnType<typeof parseCueFileReferences>[number] | { fileName: string; patchable: boolean };

// A redump GD-ROM dump ships a `.gdi` alongside the `.cue` for the same
// disc. Find a sibling `.gdi` that references the same tracks so it rides on
// the disc (its own GDI section) instead of becoming a separate ROM.
const findSiblingGdi = (
  files: PatchFileInstance[],
  used: Set<PatchFileInstance>,
  references: SheetTrackReference[],
): { file: PatchFileInstance; text: string } | undefined => {
  const cueBinNames = new Set(references.map((reference) => getBaseFileName(reference.fileName).toLowerCase()));
  for (const file of files) {
    if (!file || used.has(file) || !isGdiEntryFileName(file.fileName)) continue;
    const text = decodeUtf8(getPatchFileBytes(file));
    const gdiRefs = parseGdiFileReferences(text).map((name) => getBaseFileName(name).toLowerCase());
    if (gdiRefs.length > 0 && gdiRefs.every((name) => cueBinNames.has(name))) return { file, text };
  }
  return undefined;
};

/** One asset for each file the sheet names, marking it as used, plus the names no file has. */
const buildSheetTrackAssets = (
  references: SheetTrackReference[],
  {
    fileByName,
    groupId,
    sheetIndex,
    sheetTexts,
    used,
  }: {
    fileByName: Map<string, PatchFileInstance>;
    groupId: string;
    sheetIndex: number;
    sheetTexts: Parameters<typeof makeTrackAsset>[5];
    used: Set<PatchFileInstance>;
  },
) => {
  const missingReferences: string[] = [];
  const trackAssets: InputAsset[] = [];
  for (const reference of references) {
    const trackFile = fileByName.get(getBaseFileName(reference.fileName).toLowerCase());
    if (!trackFile) {
      missingReferences.push(reference.fileName);
      continue;
    }
    used.add(trackFile);
    trackAssets.push(
      makeTrackAsset(
        makeInputId(sheetIndex, trackFile.fileName, normalizeArchiveEntryName),
        trackFile.fileName,
        trackFile,
        groupId,
        { ...reference, member: reference.fileName },
        sheetTexts,
      ),
    );
  }
  return { missingReferences, trackAssets };
};

/** Group one cue or gdi sheet with its tracks (and a cue's sibling gdi), marking each grouped file as used. */
const buildSheetGroup = (
  sheetFile: PatchFileInstance,
  sheetIndex: number,
  {
    fileByName,
    files,
    options,
    used,
  }: {
    fileByName: Map<string, PatchFileInstance>;
    files: PatchFileInstance[];
    options: ApplyWorkflowOptions | undefined;
    used: Set<PatchFileInstance>;
  },
): { gdiFile: PatchFileInstance | undefined; groupAssets: InputAsset[] } => {
  const isCue = isCueEntryFileName(sheetFile.fileName);
  const sheetText = decodeUtf8(getPatchFileBytes(sheetFile));
  const cueText = isCue ? sheetText : undefined;
  const references: SheetTrackReference[] = isCue
    ? parseCueFileReferences(sheetText)
    : parseGdiFileReferences(sheetText).map((fileName) => ({ fileName, patchable: true }));
  const groupId = makeInputId(sheetIndex, sheetFile.fileName, normalizeArchiveEntryName, "-group");
  const siblingGdi = isCue ? findSiblingGdi(files, used, references) : undefined;
  const gdiText = isCue ? siblingGdi?.text : sheetText;
  const { missingReferences, trackAssets } = buildSheetTrackAssets(references, {
    fileByName,
    groupId,
    sheetIndex,
    sheetTexts: { cueText, gdiText },
    used,
  });
  const sheetAsset = isCue
    ? makeCueAsset(`${groupId}-cue`, sheetFile.fileName, sheetFile, groupId, sheetText)
    : makeGdiAsset(`${groupId}-gdi`, sheetFile.fileName, sheetFile, groupId, sheetText);
  reportCueInputCandidates({
    candidates: [
      makeAssetSelectionCandidate(sheetAsset),
      ...trackAssets.map(makeAssetSelectionCandidate),
      ...missingReferences.map((fileName) => makeMissingTrackSelectionCandidate(sheetIndex, fileName, groupId, true)),
    ],
    cueFileName: sheetFile.fileName,
    groupId,
    missingReferences,
    options,
    patchable: missingReferences.length === 0 && trackAssets.some((asset) => asset.patchable),
    trackFileNames: trackAssets.map((asset) => asset.fileName),
  });
  if (missingReferences.length)
    throw new Error(`${isCue ? "CUE" : "GDI"} file references missing file(s): ${missingReferences.join(", ")}`);
  used.add(sheetFile);
  const groupAssets = [sheetAsset, ...trackAssets];
  if (siblingGdi) {
    used.add(siblingGdi.file);
    groupAssets.push(
      makeGdiAsset(`${groupId}-gdi`, siblingGdi.file.fileName, siblingGdi.file, groupId, siblingGdi.text),
    );
  }
  return { gdiFile: siblingGdi?.file, groupAssets };
};

const readDirectSourceFile = async (
  file: PatchFileInstance,
  sourceByFile: DirectSourcesByFile,
): Promise<File | undefined> => {
  const source = sourceByFile.get(file)?.source;
  if (!source) throw new Error("Disc source is unavailable");
  if (source instanceof File) return source;
  const access = createSourceAccessFromSource(source, file.fileName);
  const blob = access.getBlob() || (await access.getFileHandle()?.getFile());
  return blob ? new File([blob], file.fileName) : undefined;
};

/** The group's assets as ingest reads them from the source files, or as grouped when the runtime has no ingest. */
const ingestSheetGroup = async (
  {
    groupAssets,
    sheetFile,
    sourceByFile,
  }: { groupAssets: InputAsset[]; sheetFile: PatchFileInstance; sourceByFile: DirectSourcesByFile },
  options: ApplyWorkflowOptions | undefined,
  runtime: InputPreparationRuntime,
): Promise<InputAsset[]> => {
  if (!runtime.ingest?.run) return groupAssets;
  const groupFiles = [...new Set([sheetFile, ...groupAssets.map((asset) => asset.file)])];
  const ingestFiles = await Promise.all(groupFiles.map((file) => readDirectSourceFile(file, sourceByFile)));
  const [sheetSource, ...trackSources] = ingestFiles;
  const companions = trackSources.filter((source): source is File => !!source);
  if (!sheetSource) throw new Error("Disc sheet source is unavailable");
  return ingestDiscInputAssets(groupAssets, sheetSource, companions, options, runtime);
};

const prepareMultipleDirectInputAssets = async (
  sources: SourceRef[],
  options: ApplyWorkflowOptions | undefined,
  runtime: InputPreparationRuntime = { name: "browser", sidecars: {} },
): Promise<InputAsset[] | null> => {
  const nfsFiles = findCompleteNfsGroup(sources, options);
  if (nfsFiles) {
    const [source, ...companions] = nfsFiles;
    const file = await createInputPreparationPatchFile(source, source.name, "rom", options);
    return resolveArchiveInputAssets(file, options, 0, runtime, undefined, companions);
  }
  const fallbackFileName = (index: number) => `input-${index + 1}.bin`;
  const fileNames = sources.map(
    (source, index) => getNamedSourceFileName(source, { fallback: fallbackFileName(index) }) || fallbackFileName(index),
  );
  if (!fileNames.some(isSheetFileName)) return null;
  // Only the sheets are read as text below; the tracks stay lazy.
  const files = await Promise.all(
    sources.map((source, index) =>
      isSheetFileName(fileNames[index] || "")
        ? createPatchFile(source, fallbackFileName(index))
        : createLazyPatchFile(source, fallbackFileName(index)),
    ),
  );
  const sourceByFile: DirectSourcesByFile = new Map(
    files.map((file, index) => [file, { source: sources[index], index }]),
  );
  const fileByName = new Map<string, PatchFileInstance>();
  for (const file of files) {
    const key = getBaseFileName(file.fileName).toLowerCase();
    if (!fileByName.has(key)) fileByName.set(key, file);
  }
  const assets: InputAsset[] = [];
  const used = new Set<PatchFileInstance>();
  const sheets = [
    ...files.filter((file) => isCueEntryFileName(file.fileName)),
    ...files.filter((file) => isGdiEntryFileName(file.fileName)),
  ];
  for (const sheetFile of sheets) {
    if (used.has(sheetFile)) continue;
    const sheetIndex = sourceByFile.get(sheetFile)?.index ?? 0;
    const { gdiFile, groupAssets } = buildSheetGroup(sheetFile, sheetIndex, { fileByName, files, options, used });
    assets.push(
      ...(await ingestSheetGroup({ groupAssets, sheetFile: gdiFile || sheetFile, sourceByFile }, options, runtime)),
    );
  }
  files.forEach((file, index) => {
    if (!used.has(file)) assets.push(makeRomAsset(makeInputId(index, file.fileName, normalizeArchiveEntryName), file));
  });
  return assets;
};

const prepareInput = async (
  source: SourceRef,
  role: "rom" | "patch",
  options?: InputPreparationOptions,
  runtime?: InputPreparationRuntime,
  selectedArchiveEntry?: string,
  sourceIndex = 0,
): Promise<PatchFileInstance> => {
  return (await prepareInputFile(source, role, options, runtime, selectedArchiveEntry, sourceIndex)).file;
};

const prepareInputFile = async (
  source: SourceRef,
  role: "rom" | "patch",
  options?: InputPreparationOptions,
  runtime?: InputPreparationRuntime,
  selectedArchiveEntry?: string,
  sourceIndex = 0,
): Promise<PreparedInputFileResult> => {
  emitInputPreparationTrace(options, "input.file.prepare.start", {
    role,
    source: summarizePreparationSource(source, role === "rom" ? "rom.bin" : "patch.bin"),
    sourceIndex,
  });
  const file = await createInputPreparationPatchFile(source, role === "rom" ? "rom.bin" : "patch.bin", role, options);
  emitInputPreparationTrace(options, "input.file.patch-file.created", {
    fileName: file.fileName,
    filePath: file.filePath || "",
    fileSize: file.fileSize,
    role,
  });
  const prepared = await resolveCompressedInputFile(
    file,
    role,
    options,
    runtime || { name: "browser", sidecars: {} },
    selectedArchiveEntry,
    sourceIndex,
  );
  emitInputPreparationTrace(options, "input.file.prepare.finish", {
    fileName: prepared.file.fileName,
    role,
    wasDecompressed: prepared.wasDecompressed,
  });
  return prepared;
};

export {
  getBinarySourceSize,
  getPatchLeafFileForSelection,
  getPatchLeafParentCompressionsForSelection,
  prepareInput,
  prepareInputAssets,
  prepareInputFile,
  prepareMultipleDirectInputAssets,
};
