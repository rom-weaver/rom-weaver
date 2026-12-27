import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { listRemoteFolder, type RemoteEntry } from "../../lib/remote/remote-directory.ts";
import { fetchRemoteFile, RemoteFetchError, type RemoteFile } from "../../lib/remote/remote-file-fetch.ts";
import {
  isRemoteSourceKind,
  readRemotePassword,
  readRemoteServer,
  remoteAuthorization,
  saveRemoteServer,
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

const ServerForm = ({
  busy,
  server,
  password: savedPassword,
  onConnect,
}: {
  busy: boolean;
  server: RemoteServer | null;
  password: string;
  onConnect: (server: RemoteServer, password: string) => void;
}) => {
  const localizer = useUiLocalizer();
  const [kind, setKind] = useState<RemoteServer["kind"]>(server?.kind ?? "webdav");
  const [rootUrl, setRootUrl] = useState(server?.rootUrl ?? "");
  const [username, setUsername] = useState(server?.username ?? "");
  const [password, setPassword] = useState(savedPassword);
  const signsIn = kind !== "s3";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onConnect({ kind, rootUrl: rootUrl.trim(), username: signsIn ? username : "" }, signsIn ? password : "");
  };

  return (
    <form className="emulator-saves-actions" onSubmit={submit}>
      <select
        aria-label={localizer.message("ui.remoteLibrary.kind")}
        className="select"
        value={kind}
        onChange={(event) => {
          if (isRemoteSourceKind(event.currentTarget.value)) setKind(event.currentTarget.value);
        }}
      >
        <option value="webdav">WebDAV</option>
        <option value="http-index">{localizer.message("ui.remoteLibrary.kindHttp")}</option>
        <option value="s3">{localizer.message("ui.remoteLibrary.kindS3")}</option>
      </select>
      <input
        aria-label={localizer.message("ui.remoteLibrary.address")}
        className="input"
        placeholder={localizer.message("ui.remoteLibrary.address")}
        required
        type="url"
        value={rootUrl}
        onChange={(event) => setRootUrl(event.currentTarget.value)}
      />
      {signsIn ? (
        <>
          <input
            aria-label={localizer.message("ui.remoteLibrary.username")}
            autoCapitalize="none"
            autoComplete="username"
            className="input"
            placeholder={localizer.message("ui.remoteLibrary.username")}
            spellCheck={false}
            type="text"
            value={username}
            onChange={(event) => setUsername(event.currentTarget.value)}
          />
          <input
            aria-label={localizer.message("ui.remoteLibrary.password")}
            autoComplete="current-password"
            className="input"
            placeholder={localizer.message("ui.remoteLibrary.password")}
            type="password"
            value={password}
            onChange={(event) => setPassword(event.currentTarget.value)}
          />
        </>
      ) : null}
      <button className="btn slim" disabled={busy} type="submit">
        {localizer.message("ui.remoteLibrary.connect")}
      </button>
    </form>
  );
};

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

const RemoteLibraryPanel = ({
  active = true,
  disabled = false,
  onPlay,
  onPlayStart,
}: {
  active?: boolean;
  disabled?: boolean;
  onPlay: (source: { file: File; dispose: () => Promise<void> }) => Promise<unknown>;
  onPlayStart?: () => AbortSignal;
}) => {
  const localizer = useUiLocalizer();
  const [server, setServer] = useState<RemoteServer | null>(readRemoteServer);
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState(readRemotePassword);
  const [listing, setListing] = useState<Listing | null>(null);
  const [download, setDownload] = useState<Download | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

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

  const open = (target: RemoteServer, path: string, secret = password) =>
    run(async (signal) => {
      const entries = await listRemoteFolder(
        { authorization: remoteAuthorization(target, secret), kind: target.kind, rootUrl: target.rootUrl },
        path,
        signal,
      );
      if (!signal.aborted) setListing({ entries, path });
    });

  const connect = (next: RemoteServer, secret: string) => {
    saveRemoteServer(next, secret);
    setServer(next);
    setPassword(secret);
    setEditing(false);
    setListing(null);
    void open(next, "", secret);
  };

  const forget = () => {
    abortRef.current?.abort();
    saveRemoteServer(null);
    setServer(null);
    setEditing(false);
    setListing(null);
    setPassword("");
    setError("");
  };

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
    <section aria-busy={busy} aria-labelledby="test-remote-library-title" className="emulator-saves-panel">
      <div className="emulator-saves-heading">
        <div>
          <h3 className="dlg-section-title" id="test-remote-library-title">
            {localizer.message("ui.remoteLibrary.title")}
          </h3>
          <p>{localizer.message("ui.remoteLibrary.description")}</p>
        </div>
        {server ? (
          <div className="emulator-saves-actions">
            <button className="btn slim ghost" disabled={busy} type="button" onClick={() => setEditing(!editing)}>
              {localizer.message(editing ? "ui.remoteLibrary.cancel" : "ui.remoteLibrary.edit")}
            </button>
            <button className="btn slim ghost" type="button" onClick={forget}>
              {localizer.message("ui.remoteLibrary.forget")}
            </button>
          </div>
        ) : editing ? null : (
          <button className="btn slim ghost" type="button" onClick={() => setEditing(true)}>
            {localizer.message("ui.remoteLibrary.add")}
          </button>
        )}
      </div>
      {editing ? <ServerForm busy={busy} password={password} server={server} onConnect={connect} /> : null}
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
      {server && !editing ? (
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

export { RemoteLibraryPanel };
