import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef } from "react";
import { getDroppedDirectory } from "../lib/input/dropped-files.ts";
import type { PlaylistSourceFile } from "../platform/browser/browser-playlist-api.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import type { PageFileDrop } from "../public/react/public-types.ts";
import { readFolder, readFolderInput } from "../storage/browser/playlist-folder-read.ts";
import { canWritePlaylistFolders } from "../storage/browser/playlist-folder-support.ts";
import { trackFilePicker } from "./file-picker-state.ts";

type PlaylistSource = {
  files: PlaylistSourceFile[];
  /** The picked folder, when the browser can change files in it. */
  directory: FileSystemDirectoryHandle | null;
  folderName: string | null;
};

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options: { id?: string; mode: "read" | "readwrite" }) => Promise<FileSystemDirectoryHandle>;
};

/** The listed files plus the added ones. An added file with the path of a listed one is skipped. Null when none is new. */
const mergeFiles = (listed: readonly PlaylistSourceFile[], added: readonly File[]) => {
  const known = new Set(listed.map((entry) => entry.path));
  const fresh = added.filter((file) => !known.has(file.name)).map((file) => ({ file, path: file.name }));
  return fresh.length ? [...listed, ...fresh] : null;
};

const toSourceFiles = (files: readonly File[]) => files.map((file) => ({ file, path: file.name }));

type PlaylistSourceInput = {
  localizer: Localizer;
  pageDrop?: PageFileDrop | null;
  source: PlaylistSource | null;
  setSource: Dispatch<SetStateAction<PlaylistSource | null>>;
  setRemoved: Dispatch<SetStateAction<ReadonlySet<string>>>;
  setDismissedRefusal: (key: string) => void;
  /** The track files that go with each listed disc. */
  companions: ReadonlyMap<string, readonly PlaylistSourceFile[]>;
  busyRef: { current: boolean };
  runAction: (kind: "open", action: () => Promise<void>) => Promise<void>;
  setError: (message: string) => void;
  /** Clears the written output and the notices. */
  clearOutput: () => void;
  /** Frees the written ZIP, for files that replace the ones on the page. */
  disposeZip: () => void;
  /** Forgets every plan, for files unlike the last ones. */
  resetPlan: () => void;
  /** Reads the discs of the next files again, keeping the plans on show. */
  forgetSurvey: () => void;
};

/** How files change: discs added or removed, a folder opened, dropped, or closed. */
const usePlaylistSource = ({
  busyRef,
  clearOutput,
  companions,
  disposeZip,
  forgetSurvey,
  localizer,
  pageDrop,
  resetPlan,
  runAction,
  setDismissedRefusal,
  setError,
  setRemoved,
  setSource,
  source,
}: PlaylistSourceInput) => {
  const handledDropRef = useRef(0);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  /** Starts over with other files or another folder. The choices on the page stay. */
  const replaceSource = useCallback(
    (next: PlaylistSource | null) => {
      clearOutput();
      disposeZip();
      resetPlan();
      setSource(next);
      setRemoved(new Set());
      setDismissedRefusal("");
    },
    [clearOutput, disposeZip, resetPlan, setDismissedRefusal, setRemoved, setSource],
  );

  /** Plans again with other loose files. The plan on show stays until the new one is ready. */
  const changeFiles = useCallback(
    (files: PlaylistSourceFile[]) => {
      if (!source) return;
      clearOutput();
      forgetSurvey();
      setSource({ ...source, files });
    },
    [clearOutput, forgetSurvey, setSource, source],
  );

  const reloadFolder = useCallback(
    async (directory: FileSystemDirectoryHandle) => {
      replaceSource({ directory, files: await readFolder(directory, localizer), folderName: directory.name });
    },
    [localizer, replaceSource],
  );

  const addFiles = useCallback(
    (files: File[]) => {
      if (!files.length) return;
      if (busyRef.current) {
        setError(localizer.message("ui.playlist.waitToAdd"));
        return;
      }
      const directory = getDroppedDirectory(files);
      if (directory) {
        void runAction("open", () => reloadFolder(directory));
        return;
      }
      // Loose discs join the ones listed. They replace an opened folder, which they cannot join.
      if (!source || source.folderName) {
        replaceSource({ directory: null, files: toSourceFiles(files), folderName: null });
        return;
      }
      const merged = mergeFiles(source.files, files);
      if (merged) changeFiles(merged);
    },
    [busyRef, changeFiles, localizer, reloadFolder, replaceSource, runAction, setError, source],
  );

  useEffect(() => {
    if (!(pageDrop && pageDrop.id !== handledDropRef.current)) return;
    handledDropRef.current = pageDrop.id;
    addFiles(pageDrop.files);
    pageDrop.onConsumed?.();
  }, [addFiles, pageDrop]);

  const openFolder = () => {
    const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
    // Check now rather than read canWriteFolders. It is set after the first render, and a click can come first.
    if (!(canWritePlaylistFolders() && picker)) {
      folderInputRef.current?.click();
      return;
    }
    void runAction("open", async () => {
      await reloadFolder(await trackFilePicker(() => picker.call(window, { id: "rom-weaver-playlist", mode: "read" })));
    });
  };

  /** Files from `<input webkitdirectory>`, for a browser that cannot hand out a folder handle. */
  const openFolderFiles = (list: FileList) => {
    void runAction("open", async () => {
      const { files, folderName } = readFolderInput(list, localizer);
      replaceSource({ directory: null, files, folderName });
    });
  };

  /** Leaves a disc out. An opened folder keeps the file and notes it as left out. A loose disc goes with its tracks. */
  const removeDisc = (path: string) => {
    if (!source || busyRef.current) return;
    if (source.folderName) {
      clearOutput();
      setRemoved((previous) => new Set(previous).add(path));
      return;
    }
    const leaving = new Set([path, ...(companions.get(path) ?? []).map((track) => track.path)]);
    const files = source.files.filter((entry) => !leaving.has(entry.path));
    if (files.length) changeFiles(files);
    else replaceSource(null);
  };

  return { folderInputRef, openFolder, openFolderFiles, reloadFolder, removeDisc, replaceSource, addFiles };
};

export { usePlaylistSource };
export type { PlaylistSource };
