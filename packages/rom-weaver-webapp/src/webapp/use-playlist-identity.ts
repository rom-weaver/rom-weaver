import { useCallback, useEffect, useState } from "react";
import type { FileNameSettings } from "../lib/file-name-rule.ts";
import { createLogger } from "../lib/logging.ts";
import type { PlaylistSourceFile } from "../platform/browser/browser-playlist-api.ts";
import type { PlaylistDiscIdentity } from "../platform/browser/playlist-identify.ts";
import { useFileNameSettings } from "./use-file-name-settings.ts";
import { findTrackFiles } from "../storage/browser/playlist-disc-tracks.ts";

const logger = createLogger("playlist-identity");

type DiscIdentity = PlaylistDiscIdentity & { discPath: string; fileNames: FileNameSettings };

const hasSameFiles = (left: readonly PlaylistSourceFile[], right: readonly PlaylistSourceFile[]) =>
  left.length === right.length && left.every((entry, index) => entry === right[index]);

/**
 * The first disc's sheet and the track files it names, once found.
 * Adding or removing another disc keeps the same array while those files stay.
 */
const useFirstDiscFiles = (files: readonly PlaylistSourceFile[] | undefined, firstDiscPath: string) => {
  const sheet = files?.find((entry) => entry.path === firstDiscPath);
  const [found, setFound] = useState<readonly PlaylistSourceFile[] | null>(null);

  useEffect(() => {
    if (!(sheet && files)) return;
    let current = true;
    findTrackFiles(sheet, files)
      .then((tracks) => {
        const next = [sheet, ...tracks];
        if (current) setFound((previous) => (previous && hasSameFiles(previous, next) ? previous : next));
      })
      .catch((error: unknown) => logger.warn("could not read the first disc's sheet", { error, path: sheet.path }));
    return () => {
      current = false;
    };
  }, [files, sheet]);

  return found && found[0] === sheet ? found : null;
};

/**
 * Identifies the playlist's first disc in the background. The match stays with its disc.
 * A name for another first disc is never used.
 */
const usePlaylistIdentity = (files: readonly PlaylistSourceFile[] | undefined, firstDiscPath: string) => {
  const [identity, setIdentity] = useState<DiscIdentity | null>(null);
  const discFiles = useFirstDiscFiles(files, firstDiscPath);
  // The identified name is cleaned by these choices, so a change identifies the disc again.
  const fileNames = useFileNameSettings();

  useEffect(() => {
    if (!discFiles) return;
    const abort = new AbortController();
    void import("../platform/browser/playlist-identify.ts")
      .then(({ identifyPlaylistDisc }) =>
        identifyPlaylistDisc({ discPath: firstDiscPath, files: discFiles, signal: abort.signal }),
      )
      .then((identified) => {
        if (!abort.signal.aborted) setIdentity({ ...identified, discPath: firstDiscPath, fileNames });
      });
    return () => abort.abort();
  }, [discFiles, fileNames, firstDiscPath]);

  const forgetIdentity = useCallback(() => setIdentity(null), []);
  const current = identity?.discPath === firstDiscPath ? identity : null;
  return {
    forgetIdentity,
    identification: current?.identification ? { candidate: current.identification, path: current.discPath } : null,
    identifiedName: current?.fileNames === fileNames ? current.name : "",
  };
};

export { usePlaylistIdentity };
