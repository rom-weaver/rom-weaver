import { useContext, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { listRemoteFolder, type RemoteEntry } from "../../lib/remote/remote-directory.ts";
import { scanRemoteIndex } from "../../lib/remote/remote-index.ts";
import { requestRemoteChoice } from "../../lib/remote/remote-play-request.ts";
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
import { type RemoteSourceFile, RemoteStatus, useRemoteRequests } from "./remote-download.tsx";
import { type Listing, listedEntries, RemoteFolder } from "./remote-folder-view.tsx";
import { RemoteSearchField, RemoteSearchResults } from "./remote-search-view.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

const openServerSettings = () => {
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: REMOTE_SERVER_FIELD_ID }));
};

type RemoteLibraryProps = {
  active?: boolean;
  /** Lists the root folder on open. */
  browseOnOpen?: boolean;
  disabled?: boolean;
  /** Fires before Settings opens, so a surrounding dialog can close first. */
  onOpenSettings?: () => void;
  /** Fires before the file prompt, so a surrounding dialog can close first. */
  onChosen?: () => void;
  /** A page takes files. Without one, a file asks what to do with it. */
  picker?: ServerPicker;
};

/** The saved server's folders. Remounted when Settings changes the server. */
const RemoteLibrary = ({
  active = true,
  browseOnOpen = false,
  disabled = false,
  onChosen,
  onOpenSettings,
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

  /** Downloads the files for the page, which holds them until the next app start. */
  const add = (target: RemoteServer, pick: ServerPicker["onPick"], entries: RemoteEntry[]) =>
    void run(async (signal) => {
      const sources: RemoteSourceFile[] = [];
      let accepted = false;
      try {
        for (const entry of entries) {
          sources.push(await fetchEntry({ password, server: target }, entry, signal));
          if (signal.aborted) return;
        }
        clearDownload();
        pick(sources.map((source) => source.file));
        accepted = true;
      } finally {
        if (!accepted) await Promise.all(sources.map((source) => source.cleanup().catch(() => undefined)));
      }
    });

  const use = (target: RemoteServer, entries: RemoteEntry[]) => {
    if (picker) {
      add(target, picker.onPick, entries);
      return;
    }
    const [entry] = entries;
    if (!entry) return;
    onChosen?.();
    requestRemoteChoice(entry);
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

  const openPath = (path: string) => {
    // Going to a folder leaves the search, whose results would otherwise stay over it.
    setQuery("");
    void open(server, path);
  };
  const searching = query.trim().length > 0;
  // Name order, as the folder list has it, so the search text never changes the load order.
  const ticked = [...selected.values()].sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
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

/** The revision while the page hydrates. The prerendered shell knows no server, so the first render shows none. */
const readShellRevision = () => -1;

/** Shows nothing until a server is set up. */
const RemoteLibraryPanel = (props: RemoteLibraryProps) => {
  const revision = useSyncExternalStore(subscribeRemoteServer, readRemoteServerRevision, readShellRevision);
  const server = revision < 0 ? null : readRemoteServer();
  return server ? <RemoteLibrary key={revision} {...props} server={server} /> : null;
};

export { RemoteLibraryPanel };
