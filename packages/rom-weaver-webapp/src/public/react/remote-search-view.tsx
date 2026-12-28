/** The search box over a server, and the files it finds in every folder. */

import { Search, X } from "lucide-react";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { RemoteEntry } from "../../lib/remote/remote-directory.ts";
import {
  cancelRemoteIndexScan,
  readRemoteIndex,
  scanRemoteIndex,
  subscribeRemoteIndex,
} from "../../lib/remote/remote-index.ts";
import { useDescribeRemoteError } from "./remote-download.tsx";
import { FileRow, fileListed, type FolderActions } from "./remote-folder-view.tsx";
import { folderOf, searchRemoteFiles } from "./remote-search.ts";
import { useUiLocalizer } from "./settings-context.tsx";

/** More rows than a person reads; a narrower search finds the rest. */
const MAX_ROWS = 200;
/** A pause in typing before the first read of the folders. */
const SCAN_DELAY_MS = 300;

/** The index every search box shares, read once this one holds a query. */
const useRemoteSearch = (query: string) => {
  const index = useSyncExternalStore(subscribeRemoteIndex, readRemoteIndex, readRemoteIndex);
  // Keyed on the box filling up and not on the index, so a cancelled read does not start again by itself.
  const searching = query.trim().length > 0;
  useEffect(() => {
    if (!searching) return;
    const timer = window.setTimeout(() => {
      if (readRemoteIndex().status === "idle") void scanRemoteIndex();
    }, SCAN_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searching]);
  return index;
};

const RemoteSearchField = ({ onChange, query }: { onChange: (query: string) => void; query: string }) => {
  const localizer = useUiLocalizer();
  const label = localizer.message("ui.remoteLibrary.search");
  return (
    <div className="rfb-search">
      <label className="rfb-search-box">
        <Search aria-hidden="true" />
        <input
          aria-label={label}
          autoComplete="off"
          enterKeyHint="search"
          placeholder={label}
          type="search"
          value={query}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      </label>
      {query ? (
        <button
          aria-label={localizer.message("ui.remoteLibrary.searchClear")}
          className="rfb-tool"
          type="button"
          onClick={() => onChange("")}
        >
          <X aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
};

/** Shown while the folders are read for the first time, or again. */
const Reading = ({ files, folders }: { files: number; folders: number }) => {
  const localizer = useUiLocalizer();
  return (
    <div className="rfb-empty" role="status">
      <h4>{localizer.message("ui.remoteLibrary.reading")}</h4>
      <p>{localizer.message("ui.remoteLibrary.readingCount", { files, folders })}</p>
      <button className="btn ghost" type="button" onClick={cancelRemoteIndexScan}>
        {localizer.message("ui.remoteLibrary.cancel")}
      </button>
    </div>
  );
};

const RemoteSearchResults = ({
  onClear,
  query,
  ...actions
}: FolderActions & { onClear: () => void; query: string }) => {
  const localizer = useUiLocalizer();
  const describeError = useDescribeRemoteError();
  const index = useRemoteSearch(query);
  const listed = fileListed(actions.picker);
  const hits: RemoteEntry[] = useMemo(() => searchRemoteFiles(index.files ?? [], query), [index.files, query]);
  const found = hits.filter((entry) => listed(entry.name));

  if (index.status === "scanning") return <Reading {...index.progress} />;
  const failed = index.status === "error" ? describeError(index.error) : "";
  // Before the pause after typing ends, and after a cancelled first read.
  if (!index.files) {
    return (
      <div className="rfb-empty" role="status">
        {failed ? <p>{failed}</p> : null}
        <button className="btn ghost" type="button" onClick={() => void scanRemoteIndex()}>
          {localizer.message("ui.remoteLibrary.searchRead")}
        </button>
      </div>
    );
  }
  const rows = found.slice(0, MAX_ROWS);
  return (
    <>
      {failed ? (
        <p className="rfb-note is-error" role="status">
          {failed}
        </p>
      ) : null}
      {rows.length ? (
        <>
          {actions.wide ? (
            <div aria-hidden="true" className="rfb-columns">
              <span />
              <span>{localizer.message("ui.remoteLibrary.columnName")}</span>
              <span>{localizer.message("ui.remoteLibrary.columnFolder")}</span>
              <span className="rfb-size">{localizer.message("ui.remoteLibrary.columnSize")}</span>
            </div>
          ) : null}
          <ul className="rfb-list">
            {rows.map((entry) => (
              <li key={entry.path}>
                <FileRow {...actions} entry={entry} folder={folderOf(entry)} />
              </li>
            ))}
          </ul>
          <p className="rfb-note" role="status">
            {found.length > rows.length
              ? localizer.message("ui.remoteLibrary.matchesShown", { count: found.length, shown: rows.length })
              : localizer.message("ui.remoteLibrary.matchCount", { count: found.length })}
          </p>
        </>
      ) : (
        <div className="rfb-empty" role="status">
          <h4>{localizer.message("ui.remoteLibrary.noMatches", { query: query.trim() })}</h4>
          <p>{localizer.message("ui.remoteLibrary.searched", { count: index.files.length })}</p>
          <button className="btn ghost" type="button" onClick={onClear}>
            {localizer.message("ui.remoteLibrary.searchClear")}
          </button>
        </div>
      )}
      {index.skipped ? (
        <p className="rfb-note">{localizer.message("ui.remoteLibrary.skipped", { count: index.skipped })}</p>
      ) : null}
      {index.truncated ? <p className="rfb-note">{localizer.message("ui.remoteLibrary.truncated")}</p> : null}
    </>
  );
};

export { RemoteSearchField, RemoteSearchResults };
