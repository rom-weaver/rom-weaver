import { createPatchFileFromSource } from "../../storage/shared/binary/binary-source-utils.ts";
import {
  getNamedSource,
  getNamedSourceFileName,
  getNamedSourcePath,
  getNamedSourceSize,
} from "../../storage/shared/binary/source-file-utils.ts";
import { createCleanupOnce as createStorageCleanupOnce } from "../../storage/shared/disposal.ts";
import { readBrowserOpfsPrefix } from "../../workers/protocol/browser-opfs-worker-client.ts";
import { isVfsFileRef } from "../../storage/vfs/source-ref.ts";
import { inheritSourceIdentificationPolicy } from "./input-identification-policy.ts";
import type { DirectSource, SourceRef } from "../../types/source.ts";
import type {
  PatchFileInstance,
  PatchFileConstructor as SharedPatchFileType,
} from "../../workers/protocol/patch-engine.ts";
import { PatchFile as SharedPatchFile } from "../../workers/protocol/patch-engine.ts";
import { getFileNameWithoutExtension } from "./path-utils.ts";

type ServicePatchFileConstructor = SharedPatchFileType<PatchFileInstance> &
  Parameters<typeof createPatchFileFromSource>[1] &
  (new (
    source: ArrayBuffer | ArrayBufferView | Blob | File | number | string | PatchFileInstance,
  ) => PatchFileInstance);
type CleanablePatchFile = PatchFileInstance & {
  _browserFileBacked?: boolean;
  _cleanup?: () => Promise<void> | void;
  _lazyExternalSource?: boolean;
  _file?: Blob;
  _fileHandle?: FileSystemFileHandle | null;
  _sourceRef?: PatchFileSourceRef | null;
};
type BlobBackedPatchFileOptions = {
  materialize?: boolean;
};

type PatchFileSourceRef = {
  fileName: string;
  size?: number;
  source: DirectSource;
};

type LazyExternalPatchFileOptions = {
  cleanup?: () => Promise<void> | void;
  fileHandle?: FileSystemFileHandle | null;
  filePath?: string;
  fileType?: string;
  size?: number;
};
type ExternalSourceOptions = {
  preferDirectBrowserSource?: boolean;
};
type PatchFileSourceAccess = {
  fileName: string;
  size?: number;
  getBlob: () => Blob | null;
  getExternalSource: (options?: ExternalSourceOptions) => PatchFileSourceRef | null;
  getFileHandle: () => FileSystemFileHandle | null;
  getFilePath: () => string | null;
};

const PatchFile = SharedPatchFile as RuntimeValue as ServicePatchFileConstructor;

const createPatchFile = async (
  source: Parameters<typeof createPatchFileFromSource>[0],
  fallbackFileName: string,
): Promise<PatchFileInstance> => {
  const file = (await createPatchFileFromSource(source, PatchFile, {
    fallback: fallbackFileName,
  })) as PatchFileInstance;
  inheritSourceIdentificationPolicy(source, file);
  return file;
};

const getDefaultCreatePatchOutputFileName = (fileName: string | undefined, format: string) => {
  const normalizedFileName = String(fileName || "").trim();
  if (!normalizedFileName) return `patch.${format}`;
  return `${getFileNameWithoutExtension(normalizedFileName)}.${format}`;
};

const isFileSystemFileHandleLike = (value: unknown): value is FileSystemFileHandle =>
  !!value &&
  typeof value === "object" &&
  (value as { kind?: unknown }).kind === "file" &&
  typeof (value as { getFile?: unknown }).getFile === "function";

const decodeUtf8 = (data: Uint8Array) => new TextDecoder().decode(data);

const isSupportedPatchFileSource = (value: unknown): value is DirectSource =>
  (typeof value === "string" && !!value.trim()) ||
  (typeof Blob !== "undefined" && value instanceof Blob) ||
  isFileSystemFileHandleLike(value) ||
  isVfsFileRef(value);

/** A whole, non-negative size. `Number.isFinite` is false for anything that is not a number. */
const normalizeSourceSize = (value: unknown): number | undefined =>
  Number.isFinite(value) ? Math.max(0, Math.floor(value as number)) : undefined;

const normalizePatchFileSourceRef = (
  sourceRef: { fileName?: unknown; size?: unknown; source: unknown } | null | undefined,
  fallbackFileName?: string,
  fallbackSize?: number,
): PatchFileSourceRef | null => {
  if (!sourceRef) return null;
  const directSource = sourceRef.source;
  if (!isSupportedPatchFileSource(directSource)) return null;
  const fileName =
    (typeof sourceRef.fileName === "string" && sourceRef.fileName) ||
    (typeof fallbackFileName === "string" && fallbackFileName) ||
    "";
  if (!fileName) return null;
  const size = normalizeSourceSize(sourceRef.size) ?? normalizeSourceSize(fallbackSize);
  return {
    ...(size === undefined ? {} : { size }),
    fileName,
    source: directSource,
  };
};

const attachPatchFileSourceRef = (
  file: PatchFileInstance,
  sourceRef: Parameters<typeof normalizePatchFileSourceRef>[0],
): PatchFileInstance => {
  (file as CleanablePatchFile)._sourceRef =
    normalizePatchFileSourceRef(sourceRef, file.fileName, file.fileSize) ?? undefined;
  return file;
};

// An attached source ref always has its own name.
const getPatchFileSourceRef = (file: PatchFileInstance): PatchFileSourceRef | null =>
  normalizePatchFileSourceRef((file as CleanablePatchFile)._sourceRef, file.fileName, file.fileSize);

const clonePatchFile = (file: PatchFileInstance, fileName?: string): PatchFileInstance => {
  const cloned = new PatchFile(file);
  cloned.fileName = fileName || file.fileName;
  const original = file as CleanablePatchFile;
  const clonedCleanable = cloned as CleanablePatchFile;
  if (original._browserFileBacked) clonedCleanable._browserFileBacked = true;
  clonedCleanable._cleanup = original._cleanup;
  clonedCleanable._file = original._file;
  clonedCleanable._fileHandle = original._fileHandle;
  if (original._lazyExternalSource) clonedCleanable._lazyExternalSource = true;
  attachPatchFileSourceRef(cloned, getPatchFileSourceRef(file));
  return cloned;
};

const createCleanupOnce = (cleanup?: () => Promise<void> | void) =>
  typeof cleanup === "function" ? createStorageCleanupOnce(cleanup) : undefined;

const attachPatchFileCleanup = (file: PatchFileInstance, cleanup?: () => Promise<void> | void): PatchFileInstance => {
  const cleanupOnce = createCleanupOnce(cleanup);
  if (!cleanupOnce) return file;
  const cleanable = file as CleanablePatchFile;
  const previousCleanup = cleanable._cleanup;
  cleanable._cleanup = createCleanupOnce(async () => {
    await Promise.resolve(previousCleanup?.());
    await cleanupOnce();
  });
  return file;
};

const replacePatchFileCleanup = (file: PatchFileInstance, cleanup?: () => Promise<void> | void): PatchFileInstance => {
  (file as CleanablePatchFile)._cleanup = createCleanupOnce(cleanup);
  return file;
};

const getPatchFileCleanup = (file: PatchFileInstance): (() => Promise<void> | void) | undefined =>
  (file as CleanablePatchFile)._cleanup;

const getPatchFileBlob = (file: PatchFileInstance): Blob | null => {
  const blob = (file as CleanablePatchFile)._file;
  return typeof Blob !== "undefined" && blob instanceof Blob ? blob : null;
};

const getPatchFileHandle = (file: PatchFileInstance): FileSystemFileHandle | null =>
  (file as CleanablePatchFile)._fileHandle || null;

const namedBlobSources = new WeakMap<Blob, Map<string, File>>();
const toNamedBlobSource = (blob: Blob, fileName: string): Blob => {
  if (typeof File === "undefined") return blob;
  if (blob instanceof File && blob.name === fileName) return blob;
  let aliases = namedBlobSources.get(blob);
  if (!aliases) {
    aliases = new Map();
    namedBlobSources.set(blob, aliases);
  }
  const cached = aliases.get(fileName);
  if (cached) return cached;
  const alias = new File([blob], fileName, {
    lastModified: blob instanceof File ? blob.lastModified : undefined,
    type: blob.type || "application/octet-stream",
  });
  aliases.set(fileName, alias);
  return alias;
};

const createPatchFileSourceRef = (fileName: string, source: DirectSource, size?: number): PatchFileSourceRef => ({
  ...(size === undefined ? {} : { size }),
  fileName,
  source,
});

const getExternalPatchFileSource = ({
  blob,
  fileHandle,
  fileName,
  filePath,
  options,
  size,
  sourceRef,
}: {
  blob: Blob | null;
  fileHandle: FileSystemFileHandle | null;
  fileName: string;
  filePath: string | null;
  options: ExternalSourceOptions;
  size?: number;
  sourceRef?: PatchFileSourceRef | null;
}): PatchFileSourceRef | null => {
  if (options.preferDirectBrowserSource && fileHandle) return createPatchFileSourceRef(fileName, fileHandle, size);
  if (blob && options.preferDirectBrowserSource)
    return createPatchFileSourceRef(fileName, toNamedBlobSource(blob, fileName), size);
  if (sourceRef) return sourceRef;
  if (blob) return createPatchFileSourceRef(fileName, toNamedBlobSource(blob, fileName), size);
  if (fileHandle) return createPatchFileSourceRef(fileName, fileHandle, size);
  if (filePath) return createPatchFileSourceRef(fileName, filePath, size);
  return null;
};

const createPatchFileSourceAccess = ({
  blob,
  fileHandle,
  fileName,
  filePath,
  size,
  sourceRef,
}: {
  blob: Blob | null;
  fileHandle: FileSystemFileHandle | null;
  fileName: string;
  filePath: string | null;
  size?: number;
  sourceRef?: PatchFileSourceRef | null;
}): PatchFileSourceAccess => ({
  ...(size === undefined ? {} : { size }),
  fileName,
  getBlob: () => blob,
  getExternalSource: (options = {}) =>
    getExternalPatchFileSource({ blob, fileHandle, fileName, filePath, options, size, sourceRef }),
  getFileHandle: () => fileHandle,
  getFilePath: () => filePath,
});

const readPathSourcePrefix = async (filePath: string, length: number, source?: SourceRef): Promise<Uint8Array> => {
  const directSource = getNamedSource(source as SourceRef);
  if (isVfsFileRef(directSource)) {
    const bytes = new Uint8Array(length);
    const bytesRead = await directSource.vfs.read(directSource.path, bytes, { fileOffset: 0, length });
    return bytes.subarray(0, bytesRead);
  }
  return readBrowserOpfsPrefix(filePath, length);
};

const createSourceAccessFromSource = (source: SourceRef, fallbackFileName?: string): PatchFileSourceAccess => {
  const fallback = fallbackFileName || "source.bin";
  const fileName = getNamedSourceFileName(source, { fallback }) || fallback;
  const size = normalizeSourceSize(getNamedSourceSize(source));
  const directSource = getNamedSource(source as Parameters<typeof getNamedSource>[0]) as RuntimeValue;
  return createPatchFileSourceAccess({
    blob: typeof Blob !== "undefined" && directSource instanceof Blob ? directSource : null,
    fileHandle: isFileSystemFileHandleLike(directSource) ? directSource : null,
    fileName,
    filePath: getNamedSourcePath(source as Parameters<typeof getNamedSourcePath>[0]) || null,
    size,
    sourceRef: normalizePatchFileSourceRef({ fileName, size, source: directSource }),
  });
};

const getPatchFileSourceAccess = (file: PatchFileInstance, fallbackFileName?: string): PatchFileSourceAccess => {
  const fileName = file.fileName || fallbackFileName || "source.bin";
  const size = normalizeSourceSize(file.fileSize);
  const fileHandle = getPatchFileHandle(file);
  const blob = getPatchFileBlob(file);
  const sourceRef = getPatchFileSourceRef(file);
  return createPatchFileSourceAccess({
    blob,
    fileHandle,
    fileName,
    filePath: typeof file.filePath === "string" && file.filePath.trim() ? file.filePath : null,
    size,
    sourceRef,
  });
};

const getPatchFileExternalSource = (
  file: PatchFileInstance,
  fallbackFileName?: string,
  options: ExternalSourceOptions = {},
): PatchFileSourceRef | null => getPatchFileSourceAccess(file, fallbackFileName).getExternalSource(options);

const isBlobBackedPatchFile = (file: PatchFileInstance): boolean => !!getPatchFileBlob(file);

const isLazyExternalPatchFile = (file: PatchFileInstance): boolean =>
  !!(file as CleanablePatchFile)._lazyExternalSource;

const throwLazyExternalRead = (): never => {
  throw new Error("Browser-backed file cannot be read synchronously; stage it in a worker first");
};

const createLazyExternalPatchFile = (fileName: string, options: LazyExternalPatchFileOptions = {}) => {
  const resolvedFileName = fileName || "output.bin";
  const file = new PatchFile(0) as PatchFileInstance;
  const lazyFile = file as CleanablePatchFile & {
    _byteSource?: unknown;
    _u8array?: Uint8Array;
  };
  file.fileName = resolvedFileName;
  file.fileSize = normalizeSourceSize(options.size) ?? 0;
  file.fileType = options.fileType || "application/octet-stream";
  if (options.filePath) file.filePath = options.filePath;
  delete lazyFile._byteSource;
  delete lazyFile._u8array;
  lazyFile._browserFileBacked = true;
  lazyFile._lazyExternalSource = true;
  lazyFile._fileHandle = options.fileHandle;
  file.readIntoAt = throwLazyExternalRead as PatchFileInstance["readIntoAt"];
  file.readBytesAt = throwLazyExternalRead as NonNullable<PatchFileInstance["readBytesAt"]>;
  file.readU8At = throwLazyExternalRead as NonNullable<PatchFileInstance["readU8At"]>;
  file.materialize = throwLazyExternalRead as PatchFileInstance["materialize"];
  file.slice = throwLazyExternalRead as PatchFileInstance["slice"];
  attachPatchFileCleanup(file, options.cleanup);
  return attachPatchFileSourceRef(file, {
    fileName: resolvedFileName,
    size: file.fileSize,
    source: options.filePath || options.fileHandle,
  });
};

const getBlobFileName = (blob: Blob, fileName: string): string =>
  fileName || (blob as Blob & { name?: string }).name || "output.bin";

// Morph an EXISTING input file in place from Blob/byte-backed to OPFS-path-backed: drop the in-memory
// bytes (freeing a large Blob's native backing on memory-constrained WebKit) and route every read to
// `filePath` through a worker. Mirrors createLazyExternalPatchFile but mutates the live instance so the
// session's existing references (input assets, the apply flow) follow it onto the staged OPFS copy.
const createLazyBlobBackedPatchFile = (
  blob: Blob,
  fileName: string,
  cleanup?: () => Promise<void> | void,
  fileHandle?: FileSystemFileHandle | null,
) => {
  const resolvedFileName = getBlobFileName(blob, fileName);
  const file = createLazyExternalPatchFile(resolvedFileName, {
    cleanup,
    fileHandle,
    fileType: blob.type,
    size: blob.size,
  });
  const lazyFile = file as CleanablePatchFile;
  lazyFile._file = blob;
  attachPatchFileSourceRef(file, {
    fileName: resolvedFileName,
    size: blob.size,
    source: blob,
  });
  inheritSourceIdentificationPolicy(blob, file);
  return file;
};

const createBlobBackedPatchFile = async (
  blob: Blob,
  fileName: string,
  cleanup?: () => Promise<void> | void,
  fileHandle?: FileSystemFileHandle | null,
  options: BlobBackedPatchFileOptions = {},
) => {
  if (options.materialize === false) return createLazyBlobBackedPatchFile(blob, fileName, cleanup, fileHandle);
  const resolvedFileName = getBlobFileName(blob, fileName);
  const file = (await createPatchFile(
    blob as Blob & { name?: string; type?: string },
    resolvedFileName,
  )) as PatchFileInstance;
  file.fileName = resolvedFileName;
  (file as CleanablePatchFile)._file = blob;
  (file as CleanablePatchFile)._fileHandle = fileHandle;
  attachPatchFileCleanup(file, cleanup);
  attachPatchFileSourceRef(file, {
    fileName: resolvedFileName,
    size: blob.size,
    source: blob,
  });
  return file;
};

// createPatchFile reads a Blob whole into the page heap. Keep it Blob-backed instead, even when it also names
// an OPFS copy (a server download); reads then go through a worker, so a disc never lands on the main thread.
const createLazyPatchFile = async (source: SourceRef, fallbackFileName: string): Promise<PatchFileInstance> => {
  const sourceAccess = createSourceAccessFromSource(source, fallbackFileName);
  const blob = sourceAccess.getBlob();
  if (!blob) return createPatchFile(source as Parameters<typeof createPatchFile>[0], fallbackFileName);
  const file = await createBlobBackedPatchFile(blob, sourceAccess.fileName, undefined, sourceAccess.getFileHandle(), {
    materialize: false,
  });
  inheritSourceIdentificationPolicy(source, file);
  return file;
};

const getPatchFileBytes = (file: PatchFileInstance): Uint8Array => {
  if (isLazyExternalPatchFile(file)) throwLazyExternalRead();
  const stored = (file as { _u8array?: Uint8Array })._u8array;
  if (stored) return new Uint8Array(stored);
  const bytes = new Uint8Array(Math.max(0, file.fileSize || 0));
  if (bytes.byteLength && typeof file.readIntoAt === "function") file.readIntoAt(bytes, 0, bytes.byteLength, 0);
  return bytes;
};

const createOutputFile = (bytes: Uint8Array, fileName: string): PatchFileInstance => {
  const file = new PatchFile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  file.fileName = fileName;
  return file as PatchFileInstance;
};

export type { PatchFileInstance };
export {
  attachPatchFileCleanup,
  attachPatchFileSourceRef,
  clonePatchFile,
  createBlobBackedPatchFile,
  createLazyExternalPatchFile,
  createLazyPatchFile,
  createOutputFile,
  createPatchFile,
  createSourceAccessFromSource,
  readPathSourcePrefix,
  decodeUtf8,
  getDefaultCreatePatchOutputFileName,
  getPatchFileBlob,
  getPatchFileBytes,
  getPatchFileCleanup,
  replacePatchFileCleanup,
  getPatchFileExternalSource,
  getPatchFileHandle,
  getPatchFileSourceAccess,
  isBlobBackedPatchFile,
  isLazyExternalPatchFile,
};
