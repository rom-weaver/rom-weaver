import { useCallback, useEffect, useState } from "react";
import type { PlaylistSourceFile } from "../platform/browser/browser-playlist-api.ts";
import type { PlaylistDiscIdentity } from "../platform/browser/playlist-identify.ts";

type DiscIdentity = PlaylistDiscIdentity & { discPath: string };

/**
 * Identifies the playlist's first disc in the background. The match stays with the disc it came
 * from, so a name for another first disc is never used.
 */
const usePlaylistIdentity = (files: readonly PlaylistSourceFile[] | undefined, firstDiscPath: string) => {
  const [identity, setIdentity] = useState<DiscIdentity | null>(null);

  useEffect(() => {
    if (!(files && firstDiscPath)) return;
    const abort = new AbortController();
    void import("../platform/browser/playlist-identify.ts")
      .then(({ identifyPlaylistDisc }) =>
        identifyPlaylistDisc({ discPath: firstDiscPath, files, signal: abort.signal }),
      )
      .then((identified) => {
        if (!abort.signal.aborted) setIdentity({ ...identified, discPath: firstDiscPath });
      });
    return () => abort.abort();
  }, [files, firstDiscPath]);

  const forgetIdentity = useCallback(() => setIdentity(null), []);
  const current = identity?.discPath === firstDiscPath ? identity : null;
  return {
    forgetIdentity,
    identification: current?.identification ? { candidate: current.identification, path: current.discPath } : null,
    identifiedName: current?.name ?? "",
  };
};

export { usePlaylistIdentity };
