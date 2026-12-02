import {
  isCueEntryFileName,
  isGdiEntryFileName,
  parseCueFileReferences,
  parseGdiFileReferences,
} from "../../lib/input/archive.ts";
import type { PlaylistSourceFile } from "../../platform/browser/browser-playlist-api.ts";

// A disc sheet is a few lines; a larger file is not one.
const MAX_SHEET_BYTES = 1024 * 1024;

const parseTrackReferences = (path: string, text: string): string[] | null => {
  if (isCueEntryFileName(path)) return parseCueFileReferences(text).map((reference) => reference.fileName);
  return isGdiEntryFileName(path) ? parseGdiFileReferences(text) : null;
};

const getDirectory = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

/** The track files a `.cue` or `.gdi` names, found beside it. Any other disc file has none. */
const findTrackFiles = async (sheet: PlaylistSourceFile, files: readonly PlaylistSourceFile[]) => {
  if (!(isCueEntryFileName(sheet.path) || isGdiEntryFileName(sheet.path)) || sheet.file.size > MAX_SHEET_BYTES) {
    return [];
  }
  const byPath = new Map(files.map((entry) => [entry.path.toLowerCase(), entry]));
  const directory = getDirectory(sheet.path);
  const references = parseTrackReferences(sheet.path, await sheet.file.text()) ?? [];
  const tracks = new Set<PlaylistSourceFile>();
  for (const name of references) {
    const track = byPath.get(`${directory}${name}`.toLowerCase());
    if (track) tracks.add(track);
  }
  return [...tracks];
};

export { findTrackFiles };
