import { getPathBaseName } from "../../lib/path-utils.ts";
import { throwIfAborted } from "../../lib/errors.ts";
import type { SourceRef } from "../../types/source.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import type { RetainedRuntimeOutput } from "./types.ts";
import { copySourceToWriter } from "../shared/binary/binary-source-utils.ts";
import { getNamedSource } from "../shared/binary/source-file-utils.ts";
import { createCleanupOnce } from "../shared/disposal.ts";
import { joinVfsPath } from "./path.ts";
import { createVfsPathId } from "./path-id.ts";
import { isVfsFileRef } from "./source-ref.ts";

const OUTPUT_CHUNK_SIZE = 8 * 1024 * 1024;

const attachRuntimeCleanup = (
  output: Omit<PublicOutput, "cleanup">,
  cleanup?: () => Promise<void> | void,
): PublicOutput => {
  const baseDispose = output.dispose.bind(output);
  const dispose = createCleanupOnce(async () => {
    await baseDispose();
    await Promise.resolve(cleanup?.());
  });
  return Object.assign(output, {
    cleanup: dispose,
    dispose,
  });
};

const getOutputFileName = (fileName: string, fallback = "output.bin") => {
  return getPathBaseName(fileName, fallback);
};

const createRuntimeOutputPath = (rootPath: string, fileName: string, pathPrefix = "runtime-output") => {
  return joinVfsPath(rootPath, pathPrefix, `${createVfsPathId()}-${getOutputFileName(fileName)}`);
};

const createOutputPathCleanup =
  (vfs: PublicOutput["vfs"], filePath: string, cleanup?: () => Promise<void> | void) => async () => {
    await Promise.resolve(cleanup?.()).catch(() => undefined);
    await vfs.remove(filePath).catch(() => undefined);
  };

const createRuntimeOutputRef = async (
  outputRefPromise: Promise<Omit<PublicOutput, "cleanup">> | Omit<PublicOutput, "cleanup">,
  cleanup?: () => Promise<void> | void,
): Promise<PublicOutput> => {
  const output = await outputRefPromise;
  return attachRuntimeCleanup(output, cleanup);
};

const createRuntimeOutputFromVfs = async (
  vfs: PublicOutput["vfs"],
  filePath: string,
  fileName: string,
  options: {
    checksums?: Record<string, string>;
    cleanup?: () => Promise<void> | void;
    mediaType?: string;
    size?: number;
    timing?: PublicOutput["timing"];
  } = {},
): Promise<PublicOutput> => createRuntimeOutputRef(vfs.createOutputRef(filePath, fileName, options), options.cleanup);

const createRuntimeOutputFromBytes = async (
  vfs: PublicOutput["vfs"],
  bytes: Uint8Array,
  fileName: string,
  options: {
    cleanup?: () => Promise<void> | void;
    mediaType?: string;
    pathPrefix?: string;
  } = {},
): Promise<PublicOutput> => {
  const outputPath = createRuntimeOutputPath(vfs.rootPath, fileName, options.pathPrefix);
  const cleanup = createOutputPathCleanup(vfs, outputPath, options.cleanup);
  try {
    await vfs.truncate(outputPath, 0);
    if (bytes.byteLength) await vfs.write(outputPath, bytes, { fileOffset: 0 });
    return await createRuntimeOutputFromVfs(vfs, outputPath, fileName, {
      cleanup,
      mediaType: options.mediaType,
      size: bytes.byteLength,
    });
  } catch (error) {
    await cleanup();
    throw error;
  }
};

const createRuntimeOutputFromSource = async (
  vfs: PublicOutput["vfs"],
  source: SourceRef,
  fallbackFileName: string,
  options: {
    cleanup?: () => Promise<void> | void;
    mediaType?: string;
    pathPrefix?: string;
  } = {},
): Promise<PublicOutput> => {
  const directSource = getNamedSource(source as Parameters<typeof getNamedSource>[0]);
  const vfsSource = isVfsFileRef(directSource) ? directSource : isVfsFileRef(source) ? source : null;
  if (vfsSource && vfsSource.vfs === vfs) {
    const fileName = vfsSource.fileName || fallbackFileName;
    return createRuntimeOutputFromVfs(vfs, vfsSource.path, fileName, {
      cleanup: createOutputPathCleanup(vfs, vfsSource.path, options.cleanup),
      mediaType: options.mediaType || vfsSource.mediaType,
    });
  }
  const outputPath = createRuntimeOutputPath(vfs.rootPath, fallbackFileName, options.pathPrefix);
  const cleanup = createOutputPathCleanup(vfs, outputPath, options.cleanup);
  try {
    await vfs.truncate(outputPath, 0);
    const size = vfsSource
      ? await (async () => {
          const stat = await vfsSource.vfs.stat(vfsSource.path);
          const total = Math.max(0, Math.floor(stat?.size || 0));
          const buffer = new Uint8Array(OUTPUT_CHUNK_SIZE);
          let offset = 0;
          while (offset < total) {
            const bytesRead = await vfsSource.vfs.read(vfsSource.path, buffer, {
              fileOffset: offset,
              length: Math.min(buffer.byteLength, total - offset),
            });
            if (!bytesRead) break;
            await vfs.write(outputPath, buffer.subarray(0, bytesRead), { fileOffset: offset });
            offset += bytesRead;
          }
          return offset;
        })()
      : await copySourceToWriter(
          source,
          async (bytes, offset) => {
            await vfs.write(outputPath, bytes, { fileOffset: offset });
          },
          {
            chunkSize: OUTPUT_CHUNK_SIZE,
          },
        );
    return await createRuntimeOutputFromVfs(vfs, outputPath, fallbackFileName, {
      cleanup,
      mediaType: options.mediaType,
      size,
    });
  } catch (error) {
    await cleanup();
    throw error;
  }
};

const readRuntimeOutputBytes = async (
  output: Pick<PublicOutput, "path" | "size" | "vfs">,
): Promise<Uint8Array<ArrayBuffer>> => {
  const size = Math.max(0, Math.floor(output.size || 0));
  if (!size) return new Uint8Array(0);
  const bytes = new Uint8Array(size);
  let offset = 0;
  while (offset < size) {
    const nextLength = Math.min(OUTPUT_CHUNK_SIZE, size - offset);
    const bytesRead = await output.vfs.read(output.path, bytes, {
      bufferOffset: offset,
      fileOffset: offset,
      length: nextLength,
    });
    if (!bytesRead) break;
    offset += bytesRead;
  }
  return offset === bytes.byteLength ? bytes : bytes.subarray(0, offset);
};

/**
 * Up to `length` bytes of an output from `offset`, read straight from storage, so a caller that needs one
 * header does not copy the whole file. The result is shorter when the output ends first.
 */
const readRuntimeOutputRange = async (
  output: Pick<PublicOutput, "path" | "size" | "vfs">,
  offset: number,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> => {
  const size = Math.max(0, Math.floor(output.size || 0));
  const start = Math.min(size, Math.max(0, Math.floor(offset)));
  const bytes = new Uint8Array(Math.min(size - start, Math.max(0, Math.floor(length))));
  let filled = 0;
  while (filled < bytes.byteLength) {
    const bytesRead = await output.vfs.read(output.path, bytes, {
      bufferOffset: filled,
      fileOffset: start + filled,
      length: bytes.byteLength - filled,
    });
    if (!bytesRead) break;
    filled += bytesRead;
  }
  return filled === bytes.byteLength ? bytes : bytes.subarray(0, filled);
};

const readRuntimeOutputBlob = async (
  output: Pick<PublicOutput, "mediaType" | "path" | "size" | "vfs">,
  signal?: AbortSignal,
): Promise<Blob> => {
  throwIfAborted(signal);
  const nativeFile = await output.vfs.getFile?.(output.path);
  throwIfAborted(signal);
  if (nativeFile) {
    // getBlob callers own the returned Blob after output disposal, so removing the output path MUST NOT
    // invalidate it. Copy the OPFS snapshot into browser-managed Blob storage one chunk at a time: WebKit
    // buffers a whole `new Response(stream).blob()` about four times over, which crashes an iOS tab on a disc.
    const mediaType = output.mediaType || nativeFile.type || "application/octet-stream";
    const size = Math.max(0, Math.floor(output.size || 0));
    const parts: Blob[] = [];
    for (let offset = 0; offset < size; offset += OUTPUT_CHUNK_SIZE) {
      throwIfAborted(signal);
      const chunk = nativeFile.slice(offset, Math.min(size, offset + OUTPUT_CHUNK_SIZE));
      parts.push(new Blob([await chunk.arrayBuffer()]));
    }
    throwIfAborted(signal);
    return new Blob(parts, { type: mediaType });
  }
  const bytes = await readRuntimeOutputBytes(output);
  throwIfAborted(signal);
  // Compatibility fallback for VFS implementations that cannot expose a native disk-backed snapshot.
  // readRuntimeOutputBytes returns a freshly-owned (never SAB-backed) array; the Blob ctor snapshots it.
  return new Blob([bytes], {
    type: output.mediaType || "application/octet-stream",
  });
};

/**
 * A disk-backed view of the output for a reader that finishes while the output still exists, such as EmulatorJS,
 * which reads a game into its own buffer on every boot. Unlike readRuntimeOutputBlob it copies nothing, so the page
 * does not hold a second copy of a disc while it plays. The returned Blob stops being readable once the output path is
 * removed or rewritten, so its caller MUST keep the output until the reader is done. A VFS without native file
 * snapshots gets an owned copy instead.
 */
const readRuntimeOutputFile = async (
  output: Pick<PublicOutput, "mediaType" | "path" | "size" | "vfs">,
  signal?: AbortSignal,
): Promise<Blob> => {
  throwIfAborted(signal);
  const nativeFile = await output.vfs.getFile?.(output.path);
  throwIfAborted(signal);
  if (!nativeFile) return readRuntimeOutputBlob(output, signal);
  const size = Math.max(0, Math.floor(output.size || 0));
  // A slice of a file-backed Blob stays file-backed in every engine; it carries the output's media type.
  return nativeFile.slice(
    0,
    size > 0 ? Math.min(size, nativeFile.size) : nativeFile.size,
    output.mediaType || nativeFile.type || "application/octet-stream",
  );
};

const copyRuntimeOutputToPath = async (
  source: Pick<PublicOutput, "fileName" | "mediaType" | "path" | "size" | "vfs">,
  fileName = source.fileName,
  pathPrefix = "runtime-output/emulator",
): Promise<RetainedRuntimeOutput> => {
  const outputPath = createRuntimeOutputPath(source.vfs.rootPath, fileName, pathPrefix);
  const cleanup = createOutputPathCleanup(source.vfs, outputPath);
  const size = Math.max(0, Math.floor(source.size || 0));
  try {
    await source.vfs.truncate(outputPath, 0);
    const buffer = new Uint8Array(OUTPUT_CHUNK_SIZE);
    let offset = 0;
    while (offset < size) {
      const length = Math.min(buffer.byteLength, size - offset);
      const bytesRead = await source.vfs.read(source.path, buffer, {
        fileOffset: offset,
        length,
      });
      if (!bytesRead) throw new Error("Runtime output ended before the retained copy was complete");
      await source.vfs.write(outputPath, buffer.subarray(0, bytesRead), { fileOffset: offset });
      offset += bytesRead;
    }
    const output = await createRuntimeOutputFromVfs(source.vfs, outputPath, fileName, {
      cleanup,
      mediaType: source.mediaType,
      size,
    });
    return {
      dispose: output.dispose,
      fileName: output.fileName,
      getBlob: () => readRuntimeOutputBlob(output),
      getFile: () => readRuntimeOutputFile(output),
      mediaType: output.mediaType,
      path: output.path,
      size: output.size,
      vfs: output.vfs,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
};

const getRuntimeOutputStorage = (output: Pick<PublicOutput, "vfs">) =>
  output.vfs.hostKind === "browser-opfs" ? "opfs" : "file";

export {
  copyRuntimeOutputToPath,
  createRuntimeOutputFromBytes,
  createRuntimeOutputFromSource,
  createRuntimeOutputFromVfs,
  getRuntimeOutputStorage,
  readRuntimeOutputBlob,
  readRuntimeOutputBytes,
  readRuntimeOutputFile,
  readRuntimeOutputRange,
};
