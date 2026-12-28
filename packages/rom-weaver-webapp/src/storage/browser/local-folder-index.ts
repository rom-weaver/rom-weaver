import { normalizeTitle } from "../../lib/identify/title-index.mjs";
import { getFileStem } from "../../public/react/emulator-download.ts";
import { isPlayableFileName } from "../../public/react/remote-search.ts";
import { isSameDirectoryHandle } from "./local-folder-store.ts";
import type { LocalFolderDirectoryHandle } from "./local-folder-support.ts";
import { foldName } from "./playlist-folder-write.ts";

const MAX_LOCAL_FOLDER_DEPTH = 6;
const MAX_LOCAL_FOLDER_FILES = 10_000;

type LocalFolderRomEntry = {
  relativePath: string;
  folder: string;
  name: string;
  handle: FileSystemFileHandle;
  /** True when another playable ROM maps to the same case-folded folder and stem. */
  stemCollision: boolean;
};

type LocalFolderIndexResult = {
  entries: LocalFolderRomEntry[];
  truncatedByDepth: boolean;
  truncatedByFiles: boolean;
};

type RawEntry = Omit<LocalFolderRomEntry, "stemCollision">;

type WalkState = {
  entries: RawEntry[];
  savesHandle: FileSystemDirectoryHandle | null;
  signal: AbortSignal | undefined;
  truncatedByDepth: boolean;
  truncatedByFiles: boolean;
};

const isHiddenEntryName = (name: string): boolean => !name || name.startsWith(".");

const recordPlayableFile = (entry: FileSystemHandle, prefix: string, state: WalkState): boolean => {
  if (!isPlayableFileName(entry.name)) return true;
  if (state.entries.length >= MAX_LOCAL_FOLDER_FILES) {
    state.truncatedByFiles = true;
    return false;
  }
  state.entries.push({
    folder: prefix,
    handle: entry as FileSystemFileHandle,
    name: entry.name,
    relativePath: `${prefix}${entry.name}`,
  });
  return true;
};

const shouldSkipDirectory = async (
  entry: FileSystemDirectoryHandle,
  depth: number,
  state: WalkState,
): Promise<boolean> => {
  if (state.savesHandle && (await isSameDirectoryHandle(entry, state.savesHandle))) return true;
  if (depth >= MAX_LOCAL_FOLDER_DEPTH) {
    state.truncatedByDepth = true;
    return true;
  }
  return false;
};

const walkDirectory = async (
  folder: FileSystemDirectoryHandle,
  state: WalkState,
  location: { depth: number; prefix: string },
): Promise<void> => {
  state.signal?.throwIfAborted();
  for await (const entry of (folder as LocalFolderDirectoryHandle).values()) {
    state.signal?.throwIfAborted();
    if (isHiddenEntryName(entry.name)) continue;
    if (entry.kind === "directory") {
      if (await shouldSkipDirectory(entry as FileSystemDirectoryHandle, location.depth, state)) continue;
      await walkDirectory(entry as FileSystemDirectoryHandle, state, {
        depth: location.depth + 1,
        prefix: `${location.prefix}${entry.name}/`,
      });
    } else if (!recordPlayableFile(entry, location.prefix, state)) return;
    if (state.truncatedByFiles) return;
  }
};

const compareEntries = (left: RawEntry, right: RawEntry): number =>
  foldName(left.folder).localeCompare(foldName(right.folder)) ||
  foldName(left.name).localeCompare(foldName(right.name)) ||
  left.relativePath.localeCompare(right.relativePath);

const foldedSaveStemKey = (entry: Pick<RawEntry, "folder" | "name">): string =>
  foldName(`${entry.folder}${getFileStem(entry.name)}`);

const markStemCollisions = (sorted: readonly RawEntry[]): LocalFolderRomEntry[] => {
  const counts = new Map<string, number>();
  for (const entry of sorted) {
    const key = foldedSaveStemKey(entry);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return sorted.map((entry) => ({
    ...entry,
    stemCollision: (counts.get(foldedSaveStemKey(entry)) ?? 0) > 1,
  }));
};

/**
 * Lazily enumerates playable ROMs in `romsHandle` without calling `getFile()`,
 * skipping hidden dot entries and any configured saves directory.
 */
const indexLocalFolderRoms = async (
  romsHandle: FileSystemDirectoryHandle,
  options: { savesHandle?: FileSystemDirectoryHandle | null; signal?: AbortSignal } = {},
): Promise<LocalFolderIndexResult> => {
  const state: WalkState = {
    entries: [],
    savesHandle: options.savesHandle ?? null,
    signal: options.signal,
    truncatedByDepth: false,
    truncatedByFiles: false,
  };
  await walkDirectory(romsHandle, state, { depth: 0, prefix: "" });
  state.entries.sort(compareEntries);
  return {
    entries: markStemCollisions(state.entries),
    truncatedByDepth: state.truncatedByDepth,
    truncatedByFiles: state.truncatedByFiles,
  };
};

/** Filters indexed ROMs by normalized query words, ranking filename matches before folder matches. */
const searchLocalFolderEntries = (entries: readonly LocalFolderRomEntry[], query: string): LocalFolderRomEntry[] => {
  const words = normalizeTitle(query).split(" ").filter(Boolean);
  if (!words.length) return [...entries];
  const holdsAll = (text: string) => words.every((word) => text.includes(word));
  const byName: LocalFolderRomEntry[] = [];
  const byPath: LocalFolderRomEntry[] = [];
  for (const entry of entries) {
    if (holdsAll(normalizeTitle(entry.name))) byName.push(entry);
    else if (holdsAll(normalizeTitle(entry.relativePath))) byPath.push(entry);
  }
  return [...byName, ...byPath];
};

export type { LocalFolderIndexResult, LocalFolderRomEntry };
export { indexLocalFolderRoms, MAX_LOCAL_FOLDER_DEPTH, MAX_LOCAL_FOLDER_FILES, searchLocalFolderEntries };
