import { useEffect, useMemo, useState } from "react";
import { createLogger } from "../lib/logging.ts";
import type { PlaylistSourceFile } from "../platform/browser/browser-playlist-api.ts";
import { findTrackFiles } from "../storage/browser/playlist-disc-tracks.ts";
import { getDiscCompanions } from "./playlist-trees.ts";

const logger = createLogger("playlist-companions");

type SheetTracks = ReadonlyMap<string, readonly PlaylistSourceFile[]>;

/**
 * The track files that go with each disc, so a disc's size and the folder's tree count them.
 * The sheets are read after the first render; until then only the files named like the disc count.
 */
const usePlaylistCompanions = (files: readonly PlaylistSourceFile[] | undefined, discPaths: ReadonlySet<string>) => {
  const [sheetTracks, setSheetTracks] = useState<SheetTracks>(new Map());
  const sheets = useMemo(() => (files ?? []).filter((entry) => discPaths.has(entry.path)), [discPaths, files]);

  useEffect(() => {
    let current = true;
    void (async () => {
      const found = new Map<string, readonly PlaylistSourceFile[]>();
      for (const sheet of sheets) {
        try {
          found.set(sheet.path, await findTrackFiles(sheet, files ?? []));
        } catch (error) {
          logger.warn("could not read a disc sheet", { error, path: sheet.path });
        }
      }
      if (current) setSheetTracks(found);
    })();
    return () => {
      current = false;
    };
  }, [files, sheets]);

  return useMemo(() => getDiscCompanions(files ?? [], sheetTracks, discPaths), [discPaths, files, sheetTracks]);
};

export { usePlaylistCompanions };
