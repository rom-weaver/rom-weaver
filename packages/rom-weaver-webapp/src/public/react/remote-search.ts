/** Which server files answer a search: by the words typed, or by the names a game is released under. */

import { discParts } from "../../lib/identify/disc-set.ts";
import { baseTitle, displayTitle, normalizeTitle } from "../../lib/identify/title-index.mjs";
import type { RemoteEntry } from "../../lib/remote/remote-directory.ts";
import { getEmulatorJsCore } from "./components/emulatorjs.ts";
import { canPlay } from "./drop-choices.ts";
import { classifyDropEntry } from "./drop-destination.ts";
import { isArchiveFileName, isRomFileName } from "./file-classification.ts";

/** These name other files, which a single download does not bring along. */
const NEEDS_COMPANION_FILES = /\.(cue|gdi|m3u)$/i;

const isPlayableFileName = (name: string) =>
  !NEEDS_COMPANION_FILES.test(name) &&
  canPlay(name) &&
  (isRomFileName(name) || (isArchiveFileName(name) && !/\.rar$/i.test(name)));

/** A patch or a weave by name, or an archive named after one. */
const isPatchName = (name: string) => classifyDropEntry({ name }) === "patch";

/** A ROM or a patch that one download brings whole. */
const isServerFileName = (name: string) =>
  !NEEDS_COMPANION_FILES.test(name) && (isRomFileName(name) || isArchiveFileName(name) || isPatchName(name));

/** The path of the folder a file is in, ending with `/`, or "" at the root. */
const folderOf = (entry: RemoteEntry) => entry.path.slice(0, entry.path.length - entry.name.length);

/** A file name without the extension, and without the ROM extension inside an archive's name. */
const fileStem = (name: string) => {
  const stem = name.replace(/\.[^.]+$/, "");
  return isArchiveFileName(name) && isRomFileName(stem) ? stem.replace(/\.[^.]+$/, "") : stem;
};

/** A file name as a title is compared, with a trailing article moved to the front as game titles have it. */
const fileTitleKey = (name: string) => normalizeTitle(displayTitle(fileStem(name)));

/** A patch's path as title words. A zipped patch keeps the patch extension in its stem, which also comes off. */
const patchPathKey = (file: RemoteEntry) => {
  const stem = fileStem(file.name);
  const parts = [...folderOf(file).split("/"), isPatchName(stem) ? fileStem(stem) : stem];
  return normalizeTitle(parts.map(displayTitle).join(" "));
};

/** Files whose path holds every word typed, the ones with all of them in the file name first. */
const searchRemoteFiles = (files: readonly RemoteEntry[], query: string): RemoteEntry[] => {
  const words = normalizeTitle(query).split(" ").filter(Boolean);
  // Text with no letters or digits normalizes to nothing, and nothing would match every file.
  if (!words.length) return [];
  const holdsAll = (text: string) => words.every((word) => text.includes(word));
  const byName: RemoteEntry[] = [];
  const byFolder: RemoteEntry[] = [];
  for (const file of files) {
    if (holdsAll(normalizeTitle(file.name))) byName.push(file);
    else if (holdsAll(normalizeTitle(file.path))) byFolder.push(file);
  }
  return [...byName, ...byFolder];
};

type GameNames = {
  /** The game's name without region and revision tags. */
  title: string;
  /** The releases wanted. Without them, a file of any release of the title counts. */
  releases?: readonly string[];
  /** The ROM database's platform name or slug. A file another system reads is left out. */
  platform?: string;
};

/**
 * Playable files named after a game. With releases, only a file named after one of them counts, or else a file
 * named after the title alone: a name that carries other tags is another release.
 */
const matchRemoteGame = (files: readonly RemoteEntry[], { platform, releases, title }: GameNames): RemoteEntry[] => {
  const platformCore = platform ? getEmulatorJsCore(platform) : undefined;
  /**
   * A disc image or an archive does not say which system it is for, so it counts when the game's system has a core.
   * For a system with none, a name that picks its own core counts, and so does an archive.
   */
  const fits = (file: RemoteEntry) => {
    if (!isPlayableFileName(file.name)) return false;
    const fileCore = getEmulatorJsCore(undefined, file.name);
    if (!platform) return true;
    if (platformCore) return !fileCore || fileCore === platformCore;
    return !!fileCore || isArchiveFileName(file.name);
  };
  const wantedTitle = normalizeTitle(baseTitle(title));
  if (!releases?.length) {
    return files.filter((file) => fits(file) && normalizeTitle(baseTitle(fileStem(file.name))) === wantedTitle);
  }
  const wanted = new Set(releases.map(normalizeTitle));
  const exact = files.filter((file) => fits(file) && wanted.has(normalizeTitle(fileStem(file.name))));
  if (exact.length) return exact.sort((a, b) => a.name.localeCompare(b.name));
  return files.filter((file) => fits(file) && fileTitleKey(file.name) === wantedTitle);
};

/** A number after a title names another game in the series. */
const SEQUEL_NUMBER = /^(?:\d+|ii|iii|iv|vi|vii|viii|ix)$/;

/**
 * Patches whose name or folder holds the game's title. A patch is rarely named after a release, so the title
 * anywhere in the path counts.
 */
const matchRemotePatches = (files: readonly RemoteEntry[], { title }: Pick<GameNames, "title">): RemoteEntry[] => {
  const wanted = ` ${normalizeTitle(baseTitle(title))} `;
  if (!wanted.trim()) return [];
  return files.filter((file) => {
    if (!isPatchName(file.name)) return false;
    const path = ` ${patchPathKey(file)} `;
    const at = path.indexOf(wanted);
    return at >= 0 && !SEQUEL_NUMBER.test(path.slice(at + wanted.length).split(" ")[0] ?? "");
  });
};

/** The disc a file name says it holds. */
const discOf = (file: RemoteEntry) => discParts(fileStem(file.name))?.disc;

export {
  discOf,
  folderOf,
  isPatchName,
  isPlayableFileName,
  isServerFileName,
  matchRemoteGame,
  matchRemotePatches,
  searchRemoteFiles,
};
