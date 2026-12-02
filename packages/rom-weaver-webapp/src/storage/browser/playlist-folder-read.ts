import type { Localizer } from "../../presentation/localization/index.ts";
import type { PlaylistSourceFile } from "../../platform/browser/browser-playlist-api.ts";

// A game folder holds discs, their tracks, and up to two nested folder levels. Deeper trees are not games.
const MAX_FOLDER_DEPTH = 3;
const MAX_FOLDER_FILES = 2000;

/** Every file in a picked folder, with paths from that folder. */
const readFolder = async (directory: FileSystemDirectoryHandle, localizer: Localizer) => {
  const files: PlaylistSourceFile[] = [];
  const walk = async (folder: FileSystemDirectoryHandle, prefix: string, depth: number) => {
    for await (const entry of (
      folder as FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> }
    ).values()) {
      if (files.length >= MAX_FOLDER_FILES) {
        throw new Error(
          localizer.message("ui.playlist.folderTooLarge", { folder: directory.name, max: MAX_FOLDER_FILES }),
        );
      }
      const path = `${prefix}${entry.name}`;
      if (entry.kind === "file") files.push({ file: await (entry as FileSystemFileHandle).getFile(), path });
      else if (depth < MAX_FOLDER_DEPTH) await walk(entry as FileSystemDirectoryHandle, `${path}/`, depth + 1);
    }
  };
  await walk(directory, "", 1);
  return files;
};

/** Files from `<input webkitdirectory>`, with the picked folder's own name taken off their paths. */
const readFolderInput = (list: FileList, localizer: Localizer) => {
  const rawFiles = Array.from(list);
  const folderName = rawFiles[0]?.webkitRelativePath.split("/")[0] ?? null;
  const files: PlaylistSourceFile[] = [];
  for (const file of rawFiles) {
    const relativeParts = file.webkitRelativePath.split("/").slice(1).filter(Boolean);
    if (relativeParts.length > MAX_FOLDER_DEPTH) continue;
    if (files.length >= MAX_FOLDER_FILES) {
      throw new Error(
        localizer.message("ui.playlist.folderTooLarge", { folder: folderName ?? "", max: MAX_FOLDER_FILES }),
      );
    }
    files.push({ file, path: relativeParts.join("/") || file.name });
  }
  return { files, folderName };
};

export { readFolder, readFolderInput };
