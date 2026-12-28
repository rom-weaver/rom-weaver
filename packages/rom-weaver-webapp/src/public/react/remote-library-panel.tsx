import { useContext, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { listRemoteFolder, type RemoteEntry } from "../../lib/remote/remote-directory.ts";
import { scanRemoteIndex } from "../../lib/remote/remote-index.ts";
import {
  OPEN_SETTINGS_EVENT,
  REMOTE_SERVER_FIELD_ID,
  readRemotePassword,
  readRemoteServer,
  readRemoteServerRevision,
  remoteAuthorization,
  subscribeRemoteServer,
  type RemoteServer,
} from "../../lib/remote/remote-server.ts";
import type { ServerPicker } from "./components/ds/server-files-context.tsx";
import { Breadcrumbs, CompactBar, Footer, RefreshButton, Sidebar } from "./remote-browser-chrome.tsx";
import { RemoteDialogContext } from "./remote-dialog-context.ts";
import {
  type RemotePlayed,
  type RemoteSourceFile,
  RemoteStatus,
  toPlayed,
  useRemoteRequests,
} from "./remote-download.tsx";
import { type Listing, listedEntries, RemoteFolder } from "./remote-folder-view.tsx";
import { RemoteSearchField, RemoteSearchResults } from "./remote-search-view.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

const openServerSettings = () => {
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: REMOTE_SERVER_FIELD_ID }));
};

type RemoteLibraryProps = {
  active?: boolean;
  /** Lists the root folder right away, for a view the visitor opened to pick a file. */
  browseOnOpen?: boolean;
  disabled?: boolean;
  /** Fires before Settings opens, so a surrounding dialog can close first. */
  onOpenSettings?: () => void;
  /** The Emulator starts one file at a time. */
  onPlay?: (source: RemotePlayed) => Promise<unknown>;
  onPlayStart?: () => AbortSignal;
  /** The other pages take files instead of playing them. */
  picker?: ServerPicker;
};

/** The saved server's folders. Remounted when Settings changes the server. */
const RemoteLibrary = ({
  active = true,
  browseOnOpen = false,
  disabled = false,
  onOpenSettings,
  onPlay,
  onPlayStart,
  picker,
  server,
}: RemoteLibraryProps & { server: RemoteServer }) => {
  const localizer = useUiLocalizer();
  const dialog = useContext(RemoteDialogContext);
  const [password] = useState(readRemotePassword);
  const [listing, setListing] = useState<Listing | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ReadonlyMap<string, RemoteEntry>>(new Map());
  const { busy, cancel, clearDownload, download, error, fetchEntry, keptGameId, run } =
    useRemoteRequests("remote-library");
  const headingId = useId();

  useEffect(() => {
    if (!active) cancel();
  }, [active, cancel]);

  const open = (target: RemoteServer, path: string) =>
    run(async (signal) => {
      const entries = await listRemoteFolder(
        { authorization: remoteAuthorization(target, password), kind: target.kind, rootUrl: target.rootUrl },
        path,
        signal,
      );
      if (signal.aborted) return;
      setListing({ entries, path });
      setSelected(new Map());
    });

  const browseOnOpenRef = useRef(browseOnOpen ? () => void open(server, "") : null);
  useEffect(() => {
    browseOnOpenRef.current?.();
  }, []);

  /** Hands the files on, and says whether the page or the player kept them. */
  const deliver = async (sources: RemoteSourceFile[]) => {
    if (picker) {
      // The page holds these files; the next start of the app removes the downloads.
      picker.onPick(sources.map((source) => source.file));
      return true;
    }
    const [source] = sources;
    if (!(source && onPlay)) return false;
    return (await onPlay(toPlayed(source))) !== false;
  };

  const use = (target: RemoteServer, entries: RemoteEntry[]) => {
    const parentSignal = onPlayStart?.();
    void run(async (signal) => {
      const sources: RemoteSourceFile[] = [];
      let accepted = false;
      try {
        for (const entry of entries) {
          sources.push(await fetchEntry(target, password, entry, signal));
          if (signal.aborted) return;
        }
        clearDownload();
        accepted = await deliver(sources);
      } finally {
        if (!accepted) await Promise.all(sources.map((source) => source.cleanup().catch(() => undefined)));
      }
    }, parentSignal);
  };

  const toggle = (entry: RemoteEntry) =>
    setSelected((current) => {
      const next = new Map(current);
      if (!next.delete(entry.path)) next.set(entry.path, entry);
      return next;
    });

  const changeServer = () => {
    onOpenSettings?.();
    openServerSettings();
  };

  const openPath = (path: string) => void open(server, path);
  const searching = query.trim().length > 0;
  const ticked = [...selected.values()];
  const bar = { busy, onOpen: openPath, path: listing?.path ?? null };
  const rescan = () => void scanRemoteIndex();
  const status = <RemoteStatus download={download} error={error} onCancel={cancel} />;
  const actions = {
    busy,
    disabled,
    isKept: (entry: RemoteEntry) => keptGameId(entry) !== undefined,
    onOpen: openPath,
    onToggle: toggle,
    onUse: (used: RemoteEntry[]) => use(server, used),
    picker,
    selected,
    wide: !!dialog,
  };
  const files = searching ? (
    <RemoteSearchResults {...actions} onClear={() => setQuery("")} query={query} />
  ) : (
    <RemoteFolder {...actions} entries={listedEntries(listing, picker)} listing={listing} />
  );
  const search = <RemoteSearchField onChange={setQuery} query={query} />;

  if (dialog) {
    return (
      <section aria-busy={busy} aria-label={localizer.message("ui.remoteLibrary.title")} className="rfb rfb-wide">
        <div className="rfb-split">
          <Sidebar
            onChangeServer={changeServer}
            onChooseFromDevice={dialog.chooseFromDevice}
            onOpenRoot={() => openPath("")}
            rootUrl={server.rootUrl}
          />
          <div className="rfb-main">
            {searching ? null : <Breadcrumbs {...bar} />}
            <div className="rfb-search-row">
              {search}
              {searching ? <RefreshButton busy={busy} onRefresh={rescan} /> : null}
            </div>
            {status}
            {files}
          </div>
        </div>
        <Footer
          busy={busy}
          count={ticked.length}
          onAdd={() => use(server, ticked)}
          onCancel={dialog.cancel}
          picker={picker}
        />
      </section>
    );
  }
  return (
    <section aria-busy={busy} aria-labelledby={headingId} className="rfb">
      <CompactBar
        {...bar}
        headingId={headingId}
        onChangeServer={changeServer}
        onRefresh={searching ? rescan : undefined}
        rootUrl={server.rootUrl}
      />
      <div className="rfb-search-row">{search}</div>
      {status}
      {files}
      {ticked.length ? (
        <div className="rfb-foot">
          <button className="btn primary" disabled={busy} type="button" onClick={() => use(server, ticked)}>
            {localizer.message("ui.select.addFiles", { count: ticked.length })}
          </button>
        </div>
      ) : null}
    </section>
  );
};

/** Shows nothing until a server is set up. */
const RemoteLibraryPanel = (props: RemoteLibraryProps) => {
  const revision = useSyncExternalStore(subscribeRemoteServer, readRemoteServerRevision, readRemoteServerRevision);
  const server = readRemoteServer();
  return server ? <RemoteLibrary key={revision} {...props} server={server} /> : null;
};

export { RemoteLibraryPanel };
