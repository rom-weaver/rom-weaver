import type { BrowserPlaylistPlan, PlaylistSourceFile } from "../platform/browser/browser-playlist-api.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import type { PathTreeRow } from "../public/react/components/ds/extraction-tree.tsx";
import { getBaseName } from "../storage/shared/path-utils.ts";
import { isNameChange } from "./playlist-planning.ts";

/** How the playlist is saved. */
type PlaylistFormat = "zip" | "m3u" | "folder";

type TreeEntry = { path: string; size?: number; note?: string; leaf?: boolean };

type PlaylistTree = {
  rows: PathTreeRow[];
  /** The files in the tree, not its folders. */
  fileCount: number;
  /** What the files add up to; absent when a file's size is not known. */
  totalBytes?: number;
};

const textBytes = (text: string) => new TextEncoder().encode(text).length;

const getStem = (path: string) => path.replace(/\.[^./]*$/, "");

/** Rows for the entries in the order given, with a folder row before the first entry in it. */
const buildTree = (entries: readonly TreeEntry[], localizer: Localizer, root?: string): PlaylistTree => {
  const offset = root ? 1 : 0;
  const rows: PathTreeRow[] = root ? [{ depth: 0, key: `dir:/${root}`, name: `${root}/` }] : [];
  const folders = new Set<string>();
  let totalBytes: number | undefined = 0;
  for (const entry of entries) {
    const segments = entry.path.split("/");
    const parents = segments.slice(0, -1);
    parents.forEach((segment, index) => {
      const folder = parents.slice(0, index + 1).join("/");
      if (folders.has(folder)) return;
      folders.add(folder);
      rows.push({ depth: offset + index, key: `dir:${folder}`, name: `${segment}/` });
    });
    rows.push({
      depth: offset + parents.length,
      key: `file:${entry.path}`,
      leaf: entry.leaf,
      name: segments.at(-1) ?? entry.path,
      note: entry.note,
      size: typeof entry.size === "number" ? localizer.formatBytes(entry.size) : undefined,
    });
    totalBytes = typeof entry.size === "number" && totalBytes !== undefined ? totalBytes + entry.size : undefined;
  }
  return { fileCount: entries.length, rows, totalBytes };
};

/**
 * The track files that go with each disc: the ones its sheet names, and the files beside it that
 * share its name (`Game.img` and `Game.sub` for `Game.ccd`).
 */
const getDiscCompanions = (
  files: readonly PlaylistSourceFile[],
  sheetTracks: ReadonlyMap<string, readonly PlaylistSourceFile[]>,
  discPaths: ReadonlySet<string>,
) => {
  const byStem = new Map<string, PlaylistSourceFile[]>();
  for (const entry of files) {
    if (discPaths.has(entry.path)) continue;
    const stem = getStem(entry.path).toLowerCase();
    byStem.set(stem, [...(byStem.get(stem) ?? []), entry]);
  }
  const companions = new Map<string, PlaylistSourceFile[]>();
  for (const disc of discPaths) {
    const named = [...(sheetTracks.get(disc) ?? []), ...(byStem.get(getStem(disc).toLowerCase()) ?? [])];
    companions.set(disc, [...new Set(named)]);
  }
  return companions;
};

type FolderTreeInput = {
  folderName: string;
  files: readonly PlaylistSourceFile[];
  /** The listed discs, in playlist order. */
  listed: readonly string[];
  /** Discs the user removed from the playlist. */
  leftOut: ReadonlySet<string>;
  companions: ReadonlyMap<string, readonly PlaylistSourceFile[]>;
  localizer: Localizer;
};

/** Orders paths by code unit, so the same files list the same way in every locale. */
const comparePaths = (left: string, right: string) => {
  if (left === right) return 0;
  return left < right ? -1 : 1;
};

/** The opened folder: each disc noted with its number, its tracks, and the files the playlist does not use. */
const buildFolderTree = ({ companions, files, folderName, leftOut, listed, localizer }: FolderTreeInput) => {
  const tracks = new Set([...companions.values()].flatMap((track) => track.map((entry) => entry.path)));
  const getNote = (path: string) => {
    const index = listed.indexOf(path);
    if (index >= 0) return localizer.message("ui.playlist.discNumber", { n: index + 1 });
    if (leftOut.has(path)) return localizer.message("ui.playlist.noteLeftOut");
    return localizer.message(tracks.has(path) ? "ui.playlist.noteTrack" : "ui.playlist.noteNotUsed");
  };
  const entries = [...files]
    .sort((left, right) => comparePaths(left.path, right.path))
    .map((entry) => ({
      leaf: listed.includes(entry.path),
      note: getNote(entry.path),
      path: entry.path,
      size: entry.file.size,
    }));
  return buildTree(entries, localizer, folderName);
};

type OutputTreeInput = {
  format: PlaylistFormat;
  plan: BrowserPlaylistPlan;
  /** The plan the output follows: the ZIP's bundle, or the rename in place. */
  outputPlan: BrowserPlaylistPlan | null;
  files: readonly PlaylistSourceFile[];
  folderName: string | null;
  localizer: Localizer;
};

const getCompressedNote = (path: string) => {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return extension === "chd" || extension === "rvz" ? extension.toUpperCase() : "";
};

type BundleFile = BrowserPlaylistPlan["bundle"][number];

/** A bundle file's size in bytes: its new text, its source's size, or the playlist's text; unknown once compressed. */
const getBundleFileSize = (file: BundleFile, sourceSizes: ReadonlyMap<string, number>, playlistText: string) => {
  if (getCompressedNote(file.path)) return undefined;
  if (file.text) return textBytes(file.text);
  return file.source ? sourceSizes.get(file.source) : textBytes(playlistText);
};

const buildZipTree = ({ files, localizer, outputPlan }: OutputTreeInput) => {
  const sourceSizes = new Map(files.map((entry) => [entry.path, entry.file.size]));
  const lines = localizer.messageCount("ui.playlist.lineCount", outputPlan?.entries.length ?? 0);
  const entries = (outputPlan?.bundle ?? []).map((file) => {
    const renamed = !!file.source && getBaseName(file.source) !== getBaseName(file.path);
    const sourceNote = getCompressedNote(file.path) || (renamed ? localizer.message("ui.playlist.noteRenamed") : "");
    return {
      leaf: !file.source,
      note: file.source ? sourceNote : lines,
      path: file.path,
      size: getBundleFileSize(file, sourceSizes, outputPlan?.text ?? ""),
    };
  });
  return buildTree(entries, localizer);
};

const buildFolderOutputTree = ({ files, folderName, localizer, outputPlan, plan }: OutputTreeInput) => {
  const sizes = new Map(files.map((entry) => [entry.path, entry.file.size]));
  const renames = outputPlan?.renames ?? [];
  const renamedFrom = new Set(renames.map((rename) => rename.from));
  const renamedFiles = renames.map((rename) => ({
    note: isNameChange(rename) ? localizer.message("ui.playlist.noteRenamed") : "",
    path: rename.to,
    size: rename.text ? textBytes(rename.text) : sizes.get(rename.from),
  }));
  const keptDiscs = plan.discs
    .filter((disc) => !renamedFrom.has(disc.path))
    .map((disc) => ({ path: disc.path, size: sizes.get(disc.path) }));
  const playlist = outputPlan ?? plan;
  return buildTree(
    [
      {
        leaf: true,
        note: localizer.message("ui.playlist.noteNew"),
        path: playlist.file_name,
        size: textBytes(playlist.text),
      },
      ...renamedFiles,
      ...keptDiscs,
    ],
    localizer,
    folderName ?? undefined,
  );
};

/** What the playlist saves: the ZIP's files, the opened folder as it will be, or the lone playlist. */
const buildOutputTree = (input: OutputTreeInput): PlaylistTree => {
  const { format, localizer, plan } = input;
  if (format === "zip") return buildZipTree(input);
  if (format === "folder") return buildFolderOutputTree(input);
  const lines = localizer.messageCount("ui.playlist.lineCount", plan.entries.length);
  return buildTree([{ leaf: true, note: lines, path: plan.file_name, size: textBytes(plan.text) }], localizer);
};

export { buildFolderTree, buildOutputTree, getDiscCompanions, textBytes };
export type { PlaylistFormat, PlaylistTree };
