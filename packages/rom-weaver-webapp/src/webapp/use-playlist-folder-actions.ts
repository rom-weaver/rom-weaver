import { triggerBrowserDownload } from "../platform/browser/browser-download.ts";
import type { BrowserPlaylistPlan } from "../platform/browser/browser-playlist-api.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import { isNameChange } from "./playlist-planning.ts";
import type { PlaylistSource } from "./use-playlist-source.ts";

type PlaylistSaveInput = {
  localizer: Localizer;
  source: PlaylistSource | null;
  plan: BrowserPlaylistPlan | null;
  /** The plan that renames the discs in the folder. */
  outputPlan: BrowserPlaylistPlan | null;
  runAction: (kind: "save" | "rename" | "download", action: () => Promise<void>) => Promise<void>;
  reloadFolder: (directory: FileSystemDirectoryHandle) => Promise<void>;
  setDone: (notice: string) => void;
  /** Called once the discs are renamed, since there is nothing left to rename. */
  onRenamed: () => void;
};

/** The saves that are not a ZIP: the playlist into the opened folder, the discs renamed in it, or the playlist as a download. */
const usePlaylistSaves = ({
  localizer,
  onRenamed,
  outputPlan,
  plan,
  reloadFolder,
  runAction,
  setDone,
  source,
}: PlaylistSaveInput) => {
  const saveToFolder = () => {
    const directory = source?.directory;
    if (!(directory && plan)) return;
    void runAction("save", async () => {
      const folder = await import("../storage/browser/playlist-folder-write.ts");
      await folder.requestPlaylistFolderAccess(directory);
      await folder.savePlaylistToFolder(directory, plan.file_name, plan.text);
      setDone(localizer.message("ui.playlist.doneSaved", { fileName: plan.file_name, folder: directory.name }));
    });
  };

  const renameDiscs = () => {
    const directory = source?.directory;
    if (!(directory && outputPlan && source)) return;
    const planned = new Map(
      source.files.map((entry) => [entry.path, { lastModified: entry.file.lastModified, size: entry.file.size }]),
    );
    void runAction("rename", async () => {
      const folder = await import("../storage/browser/playlist-folder-write.ts");
      await folder.requestPlaylistFolderAccess(directory);
      await folder.renamePlaylistFolder({
        directory,
        planned,
        playlist: { fileName: outputPlan.file_name, text: outputPlan.text },
        renames: outputPlan.renames,
      });
      await reloadFolder(directory);
      onRenamed();
      setDone(
        localizer.messageCount("ui.playlist.doneRenamed", outputPlan.renames.filter(isNameChange).length, {
          fileName: outputPlan.file_name,
          folder: directory.name,
        }),
      );
    });
  };

  const downloadPlaylist = () => {
    if (!plan) return;
    void runAction("download", async () => {
      const playlist = new Blob([plan.text], { type: "audio/x-mpegurl" });
      await triggerBrowserDownload(playlist, plan.file_name, { interactive: true });
      setDone(localizer.message("ui.playlist.doneDownloaded", { fileName: plan.file_name }));
    });
  };

  return { downloadPlaylist, renameDiscs, saveToFolder };
};

export { usePlaylistSaves };
