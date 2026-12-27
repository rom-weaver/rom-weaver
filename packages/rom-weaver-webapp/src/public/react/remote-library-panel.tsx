import { useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { listRemoteFolder, type RemoteEntry } from "../../lib/remote/remote-directory.ts";
import { fetchRemoteFile, RemoteFetchError, type RemoteFile } from "../../lib/remote/remote-file-fetch.ts";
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
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import type { ServerPicker } from "./components/ds/server-files-context.tsx";
import { Breadcrumbs, CompactBar, Footer, Sidebar } from "./remote-browser-chrome.tsx";
import { RemoteDialogContext } from "./remote-dialog-context.ts";
import { type Listing, listedEntries, RemoteFolder } from "./remote-folder-view.tsx";
import { useUiLocalizer } from "./settings-context.tsx";
import { StorageFullRecovery } from "./storage-full-recovery.tsx";

const ACTIVITY_KEY = "remote-library";
type Download = { path: string; name: string; loadedBytes: number; totalBytes: number | null };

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
  onPlay?: (source: { file: File; dispose: () => Promise<void> }) => Promise<unknown>;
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
  const [download, setDownload] = useState<Download | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const headingId = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!active) abortRef.current?.abort();
  }, [active]);
  // An app update reloads an idle hidden page, which would end a download.
  const downloading = download !== null;
  useEffect(() => {
    setWorkbenchActivity(ACTIVITY_KEY, { state: downloading ? "staging" : "idle" });
    return () => setWorkbenchActivity(ACTIVITY_KEY, { state: "idle" });
  }, [downloading]);

  const describeError = useCallback(
    (reason: unknown) => {
      if (!(reason instanceof RemoteFetchError)) return String(reason);
      if (reason.kind === "blocked") return localizer.message("ui.remoteLibrary.error.blocked");
      if (reason.status === 401 || reason.status === 403) return localizer.message("ui.remoteLibrary.error.denied");
      return reason.message;
    },
    [localizer],
  );

  /** Runs one request at a time; a newer one replaces it. */
  const run = async (action: (signal: AbortSignal) => Promise<void>, parentSignal?: AbortSignal) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError("");
    try {
      await action(parentSignal ? AbortSignal.any([controller.signal, parentSignal]) : controller.signal);
    } catch (reason) {
      const aborted = reason instanceof RemoteFetchError && reason.kind === "aborted";
      if (mountedRef.current && !aborted) setError(describeError(reason));
    } finally {
      if (abortRef.current === controller && mountedRef.current) {
        abortRef.current = null;
        setBusy(false);
        setDownload(null);
      }
    }
  };

  const open = (target: RemoteServer, path: string) =>
    run(async (signal) => {
      const entries = await listRemoteFolder(
        { authorization: remoteAuthorization(target, password), kind: target.kind, rootUrl: target.rootUrl },
        path,
        signal,
      );
      if (signal.aborted) return;
      setListing({ entries, path });
      setSelected(new Set());
    });

  const browseOnOpenRef = useRef(browseOnOpen ? () => void open(server, "") : null);
  useEffect(() => {
    browseOnOpenRef.current?.();
  }, []);

  const fetchEntry = (target: RemoteServer, entry: RemoteEntry, signal: AbortSignal) => {
    setDownload({ loadedBytes: 0, name: entry.name, path: entry.path, totalBytes: entry.size });
    return fetchRemoteFile(entry.url, {
      authorization: remoteAuthorization(target, password),
      fallbackFileName: entry.name,
      onProgress: ({ loadedBytes, totalBytes }) => {
        if (!signal.aborted) setDownload({ loadedBytes, name: entry.name, path: entry.path, totalBytes });
      },
      signal,
    });
  };

  /** Hands the downloaded files on, and says whether the page or the player kept them. */
  const deliver = async (sources: RemoteFile[]) => {
    if (picker) {
      // The page holds these files; the next start of the app removes the downloads.
      picker.onPick(sources.map((source) => source.file));
      return true;
    }
    const [source] = sources;
    if (!(source && onPlay)) return false;
    return (await onPlay({ dispose: source.cleanup, file: source.file })) !== false;
  };

  const use = (target: RemoteServer, entries: RemoteEntry[]) => {
    const parentSignal = onPlayStart?.();
    void run(async (signal) => {
      const sources: RemoteFile[] = [];
      let accepted = false;
      try {
        for (const entry of entries) {
          sources.push(await fetchEntry(target, entry, signal));
          if (signal.aborted) return;
        }
        setDownload(null);
        accepted = await deliver(sources);
      } finally {
        if (!accepted) await Promise.all(sources.map((source) => source.cleanup().catch(() => undefined)));
      }
    }, parentSignal);
  };

  const toggle = (path: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const changeServer = () => {
    onOpenSettings?.();
    openServerSettings();
  };

  const openPath = (path: string) => void open(server, path);
  const entries = listedEntries(listing, picker);
  const ticked = entries.filter((entry) => selected.has(entry.path));
  const bar = { busy, onOpen: openPath, path: listing?.path ?? null };
  const status = (
    <>
      {error ? (
        <p className="rfb-note is-error" role="status">
          {error}
          <StorageFullRecovery message={error} />
        </p>
      ) : null}
      {download ? (
        <div className="rfb-status" role="status">
          <span>
            {localizer.message("ui.remoteLibrary.downloading", {
              fileName: download.name,
              size: formatByteSize(download.loadedBytes),
            })}
          </span>
          <button className="btn slim ghost" type="button" onClick={() => abortRef.current?.abort()}>
            {localizer.message("ui.remoteLibrary.cancel")}
          </button>
        </div>
      ) : null}
    </>
  );
  const folder = (
    <RemoteFolder
      busy={busy}
      disabled={disabled}
      entries={entries}
      listing={listing}
      onOpen={openPath}
      onToggle={toggle}
      onUse={(used) => use(server, used)}
      picker={picker}
      selected={selected}
      wide={!!dialog}
    />
  );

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
            <Breadcrumbs {...bar} />
            {status}
            {folder}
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
      <CompactBar {...bar} headingId={headingId} onChangeServer={changeServer} rootUrl={server.rootUrl} />
      {status}
      {folder}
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
  const revision = useSyncExternalStore(subscribeRemoteServer, readRemoteServerRevision);
  const server = readRemoteServer();
  return server ? <RemoteLibrary key={revision} {...props} server={server} /> : null;
};

export { RemoteLibraryPanel };
