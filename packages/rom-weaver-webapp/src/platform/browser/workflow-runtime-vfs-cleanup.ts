import { getPathBaseName } from "../../lib/path-utils.ts";
import { createBrowserLargeFileVfs } from "../../storage/browser/browser-large-file-vfs.ts";
import { WORKER_OPFS_MOUNTPOINT } from "../../workers/shared/worker-storage/storage-layout.ts";
import { joinPath, normalizeEntryPath } from "./workflow-runtime-helpers.ts";

const browserVfs = createBrowserLargeFileVfs({
  rootPath: WORKER_OPFS_MOUNTPOINT,
});

const toSizeByteCount = (value: unknown): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.floor(value));
};

const filterOutputCandidatesAwayFromSource = (filePaths: string[], sourcePath: string) => {
  const normalizedSourcePath = String(sourcePath || "").trim();
  if (!normalizedSourcePath) return filePaths;
  return filePaths.filter((filePath) => String(filePath || "").trim() !== normalizedSourcePath);
};

const getBrowserExtractOutputPathCandidates = (outDirPath: string, entryName: string): string[] => {
  const normalizedEntryName = normalizeEntryPath(entryName);
  const baseName = getPathBaseName(normalizedEntryName, normalizedEntryName);
  const candidates = [
    normalizedEntryName ? joinPath(outDirPath, normalizedEntryName) : "",
    baseName ? joinPath(outDirPath, baseName) : "",
  ];
  const seen = new Set<string>();
  return candidates
    .map((value) => String(value || "").trim())
    .filter((value) => {
      if (!value || seen.has(value)) return false;
      seen.add(value);
      return true;
    });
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
    const stat = await browserVfs.stat(filePath).catch(() => null);
    total += toSizeByteCount(stat?.size) ?? 0;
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
