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
import { isArchiveFileName, isRomFileName } from "./file-classification.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { StorageFullRecovery } from "./storage-full-recovery.tsx";

const ACTIVITY_KEY = "remote-library";
/** These name other files, which a single download does not bring along. */
const NEEDS_COMPANION_FILES = /\.(cue|gdi|m3u)$/i;

const isPlayableFileName = (name: string) =>
  !NEEDS_COMPANION_FILES.test(name) && (isRomFileName(name) || (isArchiveFileName(name) && !/\.rar$/i.test(name)));

const parentPath = (path: string) => path.replace(/[^/]+\/$/, "");

type Listing = { path: string; entries: RemoteEntry[] };
type Download = { path: string; name: string; loadedBytes: number; totalBytes: number | null };

type FolderActions = {
  busy: boolean;
  disabled: boolean;
  onOpen: (path: string) => void;
  onPlay: (entry: RemoteEntry) => void;
};

const RemoteEntryRow = ({ busy, disabled, entry, onOpen, onPlay }: FolderActions & { entry: RemoteEntry }) => {
  const localizer = useUiLocalizer();
  const folder = entry.kind === "folder";
  return (
    <li className="emulator-save-row">
      <div className="emulator-save-info">
        <strong>{folder ? `${entry.name}/` : entry.name}</strong>
        {entry.size === null ? null : <span>{formatByteSize(entry.size)}</span>}
      </div>
      <div className="emulator-save-actions">
        <button
          aria-label={localizer.message(folder ? "ui.remoteLibrary.openNamed" : "ui.remoteLibrary.playNamed", {
            fileName: entry.name,
          })}
          className="btn slim ghost"
          disabled={busy || (!folder && disabled)}
          type="button"
          onClick={() => (folder ? onOpen(entry.path) : onPlay(entry))}
        >
          {localizer.message(folder ? "ui.remoteLibrary.open" : "ui.keptRoms.play")}
        </button>
      </div>
    </li>
  );
};

/** The open folder, or the button that first contacts a saved server. */
const RemoteFolder = ({ listing, ...actions }: FolderActions & { listing: Listing | null }) => {
  const localizer = useUiLocalizer();
  const { busy, onOpen } = actions;
  // The server is contacted only on request, never just by opening the page.
  if (!listing) {
    return (
      <div className="emulator-saves-actions">
        <button className="btn slim ghost" disabled={busy} type="button" onClick={() => onOpen("")}>
          {localizer.message("ui.remoteLibrary.browse")}
        </button>
      </div>
    );
  }
  const entries = listing.entries.filter((entry) => entry.kind === "folder" || isPlayableFileName(entry.name));
  return (
    <>
      <p className="emulator-save-sha">/{listing.path}</p>
      <div className="emulator-saves-actions">
        {listing.path ? (
          <button
            className="btn slim ghost"
            disabled={busy}
            type="button"
            onClick={() => onOpen(parentPath(listing.path))}
          >
            {localizer.message("ui.remoteLibrary.up")}
          </button>
        ) : null}
        <button className="btn slim ghost" disabled={busy} type="button" onClick={() => onOpen(listing.path)}>
          {localizer.message("ui.remoteLibrary.refresh")}
        </button>
      </div>
      {entries.length ? (
        <ul className="emulator-saves-list">
          {entries.map((entry) => (
            <RemoteEntryRow {...actions} entry={entry} key={entry.path} />
          ))}
        </ul>
      ) : (
        <p>{localizer.message("ui.remoteLibrary.empty")}</p>
      )}
    </>
  );
};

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
  onPlay: (source: { file: File; dispose: () => Promise<void> }) => Promise<unknown>;
  onPlayStart?: () => AbortSignal;
};

/** The saved server's folders. Remounted when Settings changes the server. */
const RemoteLibrary = ({
  active = true,
  browseOnOpen = false,
  disabled = false,
  onOpenSettings,
  onPlay,
  onPlayStart,
}: RemoteLibraryProps) => {
  const localizer = useUiLocalizer();
  const [server] = useState<RemoteServer | null>(readRemoteServer);
  const [password] = useState(readRemotePassword);
  const [listing, setListing] = useState<Listing | null>(null);
  const [download, setDownload] = useState<Download | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
      if (!signal.aborted) setListing({ entries, path });
    });

  const browseOnOpenRef = useRef(browseOnOpen && server ? () => void open(server, "") : null);
  useEffect(() => {
    browseOnOpenRef.current?.();
  }, []);

  const play = (target: RemoteServer, entry: RemoteEntry) => {
    const parentSignal = onPlayStart?.();
    void run(async (signal) => {
      setDownload({ loadedBytes: 0, name: entry.name, path: entry.path, totalBytes: entry.size });
      let source: RemoteFile | undefined;
      let accepted = false;
      try {
        source = await fetchRemoteFile(entry.url, {
          authorization: remoteAuthorization(target, password),
          fallbackFileName: entry.name,
          onProgress: ({ loadedBytes, totalBytes }) => {
            if (!signal.aborted) setDownload({ loadedBytes, name: entry.name, path: entry.path, totalBytes });
          },
          signal,
        });
        if (signal.aborted) return;
        setDownload(null);
        accepted = (await onPlay({ dispose: source.cleanup, file: source.file })) !== false;
      } finally {
        if (!accepted) await source?.cleanup().catch(() => undefined);
      }
    }, parentSignal);
  };

  return (
    <section aria-busy={busy} aria-labelledby={headingId} className="emulator-saves-panel">
      <div className="emulator-saves-heading">
        <div>
          <h3 className="dlg-section-title" id={headingId}>
            {localizer.message("ui.remoteLibrary.title")}
          </h3>
          {browseOnOpen ? null : <p>{localizer.message("ui.remoteLibrary.description")}</p>}
        </div>
        <button
          className="btn slim ghost"
          type="button"
          onClick={() => {
            onOpenSettings?.();
            openServerSettings();
          }}
        >
          {localizer.message(server ? "ui.remoteLibrary.edit" : "ui.remoteLibrary.add")}
        </button>
      </div>
      {error ? (
        <p className="emulator-saves-error" role="status">
          {error}
          <StorageFullRecovery message={error} />
        </p>
      ) : null}
      {download ? (
        <p role="status">
          {localizer.message("ui.remoteLibrary.downloading", {
            fileName: download.name,
            size: formatByteSize(download.loadedBytes),
          })}{" "}
          <button className="btn slim ghost" type="button" onClick={() => abortRef.current?.abort()}>
            {localizer.message("ui.remoteLibrary.cancel")}
          </button>
        </p>
      ) : null}
      {server ? (
        <RemoteFolder
          busy={busy}
          disabled={disabled}
          listing={listing}
          onOpen={(path) => void open(server, path)}
          onPlay={(entry) => play(server, entry)}
        />
      ) : null}
    </section>
  );
};

const RemoteLibraryPanel = (props: RemoteLibraryProps) => {
  const revision = useSyncExternalStore(subscribeRemoteServer, readRemoteServerRevision);
  return <RemoteLibrary key={revision} {...props} />;
};

export { RemoteLibraryPanel, type RemoteLibraryProps };
