import type { PlaylistSourceFile } from "../../platform/browser/browser-playlist-api.ts";
import { normalizePathSeparators } from "../shared/path-utils.ts";

// A disc sheet is a few lines; a larger file is not one.
const MAX_SHEET_BYTES = 1024 * 1024;
const CUE_TRACK_FILE = /^\s*FILE\s+(?:"([^"]+)"|(\S+))/gim;
// Spaces and tabs only: the first line is the track count, and its newline must not join it to track 1.
const GDI_TRACK_FILE = /^[ \t]*\d+[ \t]+\d+[ \t]+\d+[ \t]+\d+[ \t]+(?:"([^"]+)"|(\S+))/gm;

const getSheetPattern = (path: string) => {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (extension === "cue") return CUE_TRACK_FILE;
  return extension === "gdi" ? GDI_TRACK_FILE : null;
};

const getDirectory = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

/** The track files a `.cue` or `.gdi` names, found beside it; none for any other disc file. */
const findTrackFiles = async (sheet: PlaylistSourceFile, files: readonly PlaylistSourceFile[]) => {
  const pattern = getSheetPattern(sheet.path);
  if (!pattern || sheet.file.size > MAX_SHEET_BYTES) return [];
  const byPath = new Map(files.map((entry) => [entry.path.toLowerCase(), entry]));
  const directory = getDirectory(sheet.path);
  const text = await sheet.file.text();
  const tracks = new Set<PlaylistSourceFile>();
  for (const match of text.matchAll(pattern)) {
    const name = normalizePathSeparators(match[1] ?? match[2] ?? "");
    const track = byPath.get(`${directory}${name}`.toLowerCase());
    if (track) tracks.add(track);
  }
  return [...tracks];
};

export { findTrackFiles };
