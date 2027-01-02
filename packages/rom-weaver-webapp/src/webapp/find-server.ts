/** Find's rows for the visitor's server: matching files, or the row that reads folders first. */

import { readChecksumText } from "../lib/identify/checksum-text.ts";
import { useMemo, useSyncExternalStore } from "react";
import { readRemoteIndex, type RemoteIndex, subscribeRemoteIndex } from "../lib/remote/remote-index.ts";
import { readRemoteServer } from "../lib/remote/remote-server.ts";
import { formatByteSize } from "../presentation/workflow-presentation.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import {
  folderOf,
  isPatchName,
  isServerFileName,
  matchRemoteGame,
  matchRemotePatches,
  searchRemoteFiles,
} from "../public/react/remote-search.ts";
import { identifyHashAlgorithm } from "../types/identify.ts";
import type { FindEntry } from "./find-index.ts";

const MIN_QUERY_LENGTH = 2;
const RESULT_LIMIT = 6;
/** Patches get reserved rows, so a long run of ROMs cannot push them all out. */
const PATCH_ROWS = 3;

/** The game a Find row from the identification data stands for. */
const gameOf = ({ action }: FindEntry) => {
  if (action.type === "title") {
    const { name, platform, releases } = action.title;
    return { platform, releases, title: name };
  }
  const match = action.type === "release" ? action.releases[0] : undefined;
  return match ? { platform: match.platform, releases: [match.name], title: match.name } : undefined;
};

const statusEntry = (id: string, label: string, hint: string): FindEntry => ({
  action: { type: "server-search" },
  hint,
  id: `server:${id}`,
  keywords: "",
  kind: "server",
  label,
});

const serverFindEntries = ({
  identified,
  index,
  localizer,
  query,
}: {
  /** Find's own game results, whose names also name files. */
  identified: readonly FindEntry[];
  index: RemoteIndex;
  localizer: Localizer;
  query: string;
}): FindEntry[] => {
  const text = query.trim();
  // A pasted checksum names no file.
  if (text.length < MIN_QUERY_LENGTH || identifyHashAlgorithm(readChecksumText(text) ?? "")) return [];
  if (index.status === "scanning") {
    return [
      statusEntry(
        "reading",
        localizer.message("ui.remoteLibrary.reading"),
        localizer.message("ui.remoteLibrary.readingCount", index.progress),
      ),
    ];
  }
  if (!index.files) {
    return [
      statusEntry(
        "search",
        localizer.message("ui.find.serverSearch", { query: text }),
        localizer.message(index.status === "error" ? "ui.find.serverFailed" : "ui.find.serverSearchHint"),
      ),
    ];
  }
  const files = index.files;
  // Files named after a found game come first, since a game ID is in no file name.
  const byGame = identified.flatMap((entry) => {
    const game = gameOf(entry);
    return game ? [...matchRemoteGame(files, game), ...matchRemotePatches(files, game)] : [];
  });
  const byName = searchRemoteFiles(files, text).filter((file) => isServerFileName(file.name));
  const matches = [...new Map([...byGame, ...byName].map((file) => [file.path, file])).values()];
  if (!matches.length) {
    return [
      statusEntry(
        "none",
        localizer.message("ui.find.serverNone", { query: text }),
        localizer.message("ui.find.serverNoneHint"),
      ),
    ];
  }
  const patches = matches.filter((file) => isPatchName(file.name));
  const roms = matches.filter((file) => !isPatchName(file.name));
  const patchRows = Math.min(patches.length, Math.max(RESULT_LIMIT - roms.length, PATCH_ROWS));
  const rows = [...roms.slice(0, RESULT_LIMIT - patchRows), ...patches.slice(0, patchRows)];
  return rows.map((file) => ({
    action: { entry: file, type: "server-file" },
    hint: localizer.message(isPatchName(file.name) ? "ui.find.serverPatchHint" : "ui.find.serverHint", {
      details: [folderOf(file), file.size === null ? "" : formatByteSize(file.size)].filter(Boolean).join(" · "),
    }),
    id: `server:file:${file.path}`,
    keywords: "",
    kind: "server",
    label: file.name,
  }));
};

/** The server rows for an open Find box, redrawn as folders are read. */
const useServerFindEntries = ({
  identified,
  localizer,
  open,
  query,
}: {
  identified: readonly FindEntry[];
  localizer: Localizer;
  open: boolean;
  query: string;
}): FindEntry[] => {
  const index = useSyncExternalStore(subscribeRemoteIndex, readRemoteIndex, readRemoteIndex);
  const hasServer = open && readRemoteServer() !== null;
  return useMemo(
    () => (hasServer ? serverFindEntries({ identified, index, localizer, query }) : []),
    [hasServer, identified, index, localizer, query],
  );
};

export { useServerFindEntries };
