import type { DiscBundleSheet } from "../../../platform/browser/emulator-disc-bundle.ts";

/** A `FILE` line: what precedes the name, the name, and the file type after it. */
const FILE_LINE_REGEX = /^(\s*FILE\s+)"?(.+?)"?(\s+\S+\s*)$/i;
const TRACK_LINE_REGEX = /^\s*TRACK\s+\d+\s+(\S+)\s*$/i;
const ABSOLUTE_REFERENCE_REGEX = /^(?:[a-z]:|\/)/i;

const baseName = (fileName: string) => fileName.replace(/^.*[\\/]/, "").toLowerCase();

const parseCueSheet = (text: string) => {
  const lines = text.split(/\r?\n/);
  return {
    files: lines.flatMap((line) => line.match(FILE_LINE_REGEX)?.[2] ?? []),
    tracks: lines.flatMap((line) => line.match(TRACK_LINE_REGEX)?.[1] ?? []),
  };
};

/** A lowercased path with `\`, `.`, and `..` folded, for comparing a reference with a stored file. */
const comparablePath = (path: string) => {
  const parts: string[] = [];
  for (const part of path.toLowerCase().split(/[\\/]+/)) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
};

/**
 * Matches every `FILE` reference of a cue sheet to one of `files`: the file at that path from the sheet's folder, else
 * the only file with its base name. Returns `undefined` when a reference matches no file or several, or when two
 * references that only a base name could match share one file.
 */
const matchReferences = <File extends { path: string }>(
  references: readonly string[],
  folder: string,
  files: readonly File[],
) => {
  const stored = files.map((file) => ({ file, key: comparablePath(file.path), name: baseName(file.path) }));
  const matches = new Map<string, File>();
  /** The one way each file was reached: its own path, or a reference that only its base name matched. */
  const claims = new Map<File, string>();
  for (const reference of references) {
    const key = ABSOLUTE_REFERENCE_REGEX.test(reference) ? undefined : comparablePath(`${folder}/${reference}`);
    const exact = stored.filter((entry) => entry.key === key);
    const found = exact.length ? exact : stored.filter((entry) => entry.name === baseName(reference));
    const [match] = found;
    if (found.length !== 1 || !match) return undefined;
    const claim = exact.length ? match.key : reference.toLowerCase();
    if ((claims.get(match.file) ?? claim) !== claim) return undefined;
    claims.set(match.file, claim);
    matches.set(reference, match.file);
  }
  return matches;
};

/**
 * Rewrites a cue sheet so each `FILE` line names one of the extracted `files`. Returns `undefined` when a reference
 * matches no one file, or when two tracks would share a name.
 */
const resolveCueSheet = <File extends { path: string }>(text: string, cuePath: string, files: readonly File[]) => {
  const folder = cuePath.slice(0, cuePath.lastIndexOf("/"));
  const matches = matchReferences(parseCueSheet(text).files, folder, files);
  if (!matches) return undefined;
  const sheetName = ({ path }: File) =>
    path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path.slice(path.lastIndexOf("/") + 1);
  const tracks = [...new Set(matches.values())];
  const trackPaths = Object.fromEntries(tracks.map((file) => [sheetName(file), file.path]));
  if (new Set(Object.keys(trackPaths).map((name) => name.toLowerCase())).size !== tracks.length) return undefined;
  const renameReference = (line: string) =>
    line.replace(FILE_LINE_REGEX, (whole, before: string, reference: string, after: string) => {
      const file = matches.get(reference);
      return file ? `${before}"${sheetName(file)}"${after}` : whole;
    });
  const sheet: DiscBundleSheet = {
    fileName: cuePath.slice(folder.length + 1),
    text: text.split("\n").map(renameReference).join("\n"),
    trackPaths,
  };
  return { sheet, tracks };
};

export { baseName, parseCueSheet, resolveCueSheet };
