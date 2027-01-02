import { getPathBaseName } from "../../lib/path-utils.ts";
import { createBrowserLargeFileVfs } from "../../storage/browser/browser-large-file-vfs.ts";
import { WORKER_OPFS_MOUNTPOINT } from "../../workers/shared/worker-storage/storage-layout.ts";
import { joinPath, normalizeEntryPath } from "./workflow-runtime-helpers.ts";

const browserVfs = createBrowserLargeFileVfs({
  rootPath: WORKER_OPFS_MOUNTPOINT,
});

/** A whole, non-negative size; zero for anything that is not a finite number. */
const toSizeByteCount = (value: unknown): number =>
  Number.isFinite(value) ? Math.max(0, Math.floor(value as number)) : 0;

const filterOutputCandidatesAwayFromSource = (filePaths: string[], sourcePath: string) => {
  const normalizedSourcePath = String(sourcePath || "").trim();
  if (!normalizedSourcePath) return filePaths;
  return filePaths.filter((filePath) => filePath.trim() !== normalizedSourcePath);
};

const getBrowserExtractOutputPathCandidates = (outDirPath: string, entryName: string): string[] => {
  const normalizedEntryName = normalizeEntryPath(entryName);
  const baseName = getPathBaseName(normalizedEntryName, normalizedEntryName);
  const candidates = [
    normalizedEntryName ? joinPath(outDirPath, normalizedEntryName) : "",
    baseName ? joinPath(outDirPath, baseName) : "",
  ];
  return [...new Set(candidates.map((value) => value.trim()))].filter(Boolean);
};

const readTextFromBrowserVfs = async (filePath: string): Promise<string> => {
  const stat = await browserVfs.stat(filePath);
  const size = stat?.size || 0;
  if (!size) return "";
  const bytes = new Uint8Array(size);
  await browserVfs.read(filePath, bytes, {
    bufferOffset: 0,
    fileOffset: 0,
    length: bytes.byteLength,
  });
  return new TextDecoder().decode(bytes);
};

const writeTextToBrowserVfs = async (filePath: string, text: string) => {
  const bytes = new TextEncoder().encode(text);
  await browserVfs.truncate(filePath, 0);
  if (bytes.byteLength > 0) await browserVfs.write(filePath, bytes, { fileOffset: 0 });
};

const sumBrowserVfsPathBytes = async (paths: string[]): Promise<number> => {
  let total = 0;
  for (const filePath of paths) {
    total += await browserVfs.stat(filePath).then(
      (stat) => toSizeByteCount(stat?.size),
      () => 0,
    );
  }
  return total;
};

export {
  browserVfs,
  filterOutputCandidatesAwayFromSource,
  getBrowserExtractOutputPathCandidates,
  readTextFromBrowserVfs,
  sumBrowserVfsPathBytes,
  writeTextToBrowserVfs,
};
