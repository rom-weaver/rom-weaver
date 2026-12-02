import { useCallback, useEffect, useState } from "react";
import { createLogger } from "../lib/logging.ts";
import type { PlaylistSourceFile } from "../platform/browser/browser-playlist-api.ts";
import type { PlaylistDiscIdentity } from "../platform/browser/playlist-identify.ts";
import { findTrackFiles } from "../storage/browser/playlist-disc-tracks.ts";

const logger = createLogger("playlist-identity");

type DiscIdentity = PlaylistDiscIdentity & { discPath: string };

const hasSameFiles = (left: readonly PlaylistSourceFile[], right: readonly PlaylistSourceFile[]) =>
  left.length === right.length && left.every((entry, index) => entry === right[index]);

/**
 * The first disc's sheet and the track files it names, once they are found. The array stays the
 * same while those files do, so adding or taking out another disc does not change it.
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
 * Identifies the playlist's first disc in the background. The match stays with the disc it came
 * from, so a name for another first disc is never used.
 */
const usePlaylistIdentity = (files: readonly PlaylistSourceFile[] | undefined, firstDiscPath: string) => {
  const [identity, setIdentity] = useState<DiscIdentity | null>(null);
  const discFiles = useFirstDiscFiles(files, firstDiscPath);

  useEffect(() => {
    if (!discFiles) return;
    const abort = new AbortController();
    void import("../platform/browser/playlist-identify.ts")
      .then(({ identifyPlaylistDisc }) =>
        identifyPlaylistDisc({ discPath: firstDiscPath, files: discFiles, signal: abort.signal }),
      )
      .then((identified) => {
        if (!abort.signal.aborted) setIdentity({ ...identified, discPath: firstDiscPath });
      });
    return () => abort.abort();
  }, [discFiles, firstDiscPath]);

  const forgetIdentity = useCallback(() => setIdentity(null), []);
  const current = identity?.discPath === firstDiscPath ? identity : null;
  return {
    forgetIdentity,
    identification: current?.identification ? { candidate: current.identification, path: current.discPath } : null,
    identifiedName: current?.name ?? "",
  };
};

export { usePlaylistIdentity };
