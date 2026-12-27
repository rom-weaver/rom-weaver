import { ChevronLeft, RefreshCw, Server, Settings } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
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
import { type Listing, RemoteFolder } from "./remote-folder-view.tsx";
import { useUiLocalizer } from "./settings-context.tsx";
import { StorageFullRecovery } from "./storage-full-recovery.tsx";

const ACTIVITY_KEY = "remote-library";
const parentPath = (path: string) => path.replace(/[^/]+\/$/, "");
/** The open folder's own name, empty at the root. */
const folderName = (path: string) => path.split("/").filter(Boolean).at(-1) ?? "";
/** Where the browser is, without the scheme. */
const location = (rootUrl: string, path: string) =>
  `${rootUrl.replace(/^[a-z]+:\/\//i, "").replace(/\/$/, "")}/${path}`;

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
}: RemoteLibraryProps) => {
  const localizer = useUiLocalizer();
  const [server] = useState<RemoteServer | null>(readRemoteServer);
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

  const browseOnOpenRef = useRef(browseOnOpen && server ? () => void open(server, "") : null);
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

  return (
    <section aria-busy={busy} aria-labelledby={headingId} className="rfb">
      <div className="rfb-bar">
        {listing?.path ? (
          <button
            aria-label={localizer.message("ui.remoteLibrary.up")}
            className="rfb-tool"
            disabled={busy}
            type="button"
            onClick={() => server && void open(server, parentPath(listing.path))}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
        ) : (
          <span className="rfb-lead">
            <Server aria-hidden="true" />
          </span>
        )}
        <div className="rfb-where">
          <h3 id={headingId}>{folderName(listing?.path ?? "") || localizer.message("ui.remoteLibrary.title")}</h3>
          {server ? <p className="mono">{location(server.rootUrl, listing?.path ?? "")}</p> : null}
        </div>
        {server && listing ? (
          <button
            aria-label={localizer.message("ui.remoteLibrary.refresh")}
            className="rfb-tool"
            disabled={busy}
            type="button"
            onClick={() => void open(server, listing.path)}
          >
            <RefreshCw aria-hidden="true" />
          </button>
        ) : null}
        {server ? (
          <button
            aria-label={localizer.message("ui.remoteLibrary.edit")}
            className="rfb-tool"
            title={localizer.message("ui.remoteLibrary.edit")}
            type="button"
            onClick={changeServer}
          >
            <Settings aria-hidden="true" />
          </button>
        ) : null}
      </div>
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
      {server ? (
        <RemoteFolder
          busy={busy}
          disabled={disabled}
          listing={listing}
          onOpen={(path) => void open(server, path)}
          onToggle={toggle}
          onUse={(entries) => use(server, entries)}
          picker={picker}
          selected={selected}
        />
      ) : (
        <div className="rfb-setup">
          <p>{localizer.message("ui.remoteLibrary.description")}</p>
          <button className="btn slim ghost" type="button" onClick={changeServer}>
            {localizer.message("ui.remoteLibrary.add")}
          </button>
        </div>
      )}
    </section>
  );
};

const RemoteLibraryPanel = (props: RemoteLibraryProps) => {
  const revision = useSyncExternalStore(subscribeRemoteServer, readRemoteServerRevision);
  return <RemoteLibrary key={revision} {...props} />;
};

export { RemoteLibraryPanel };
