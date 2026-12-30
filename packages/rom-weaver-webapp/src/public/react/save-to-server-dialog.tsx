import { ChevronRight, File, Folder, MonitorSmartphone } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import {
  listRemoteFolder,
  type RemoteEntry,
  toRemoteFileName,
  writeRemoteFile,
} from "../../lib/remote/remote-directory.ts";
import { RemoteFetchError } from "../../lib/remote/remote-file-fetch.ts";
import { resetRemoteIndex } from "../../lib/remote/remote-index.ts";
import {
  OPEN_SETTINGS_EVENT,
  REMOTE_SERVER_FIELD_ID,
  readRemotePassword,
  readRemoteSaveFolder,
  readRemoteServer,
  rememberRemoteSaveFolder,
  remoteAuthorization,
  type RemoteServer,
} from "../../lib/remote/remote-server.ts";
import type { SaveExport } from "../../lib/remote/save-export.ts";
import { triggerBrowserDownload } from "../../platform/browser/browser-download.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { Modal } from "./components/ds/modal.tsx";
import { CompactBar } from "./remote-browser-chrome.tsx";
import { type RemoteErrorMessages, useDescribeRemoteError, useLatestRequest } from "./remote-download.tsx";
import type { Listing } from "./remote-folder-view.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

const sourceOf = (server: RemoteServer) => ({
  authorization: remoteAuthorization(server, readRemotePassword()),
  kind: server.kind,
  rootUrl: server.rootUrl,
});

const WRITE_ERRORS: RemoteErrorMessages = {
  blocked: "ui.remoteSave.error.blocked",
  byStatus: {
    401: "ui.remoteLibrary.error.denied",
    403: "ui.remoteLibrary.error.denied",
    405: "ui.remoteSave.error.readOnly",
    507: "ui.remoteSave.error.full",
  },
};

const holds = (listing: Listing | null, name: string) =>
  !!listing?.entries.some((entry) => entry.kind === "file" && entry.name === name);

/** Folders open; files only show what is already there. */
const Entries = ({
  busy,
  entries,
  onOpen,
}: {
  busy: boolean;
  entries: RemoteEntry[];
  onOpen: (path: string) => void;
}) => {
  const localizer = useUiLocalizer();
  if (!entries.length) return <p className="rfb-note">{localizer.message("ui.remoteSave.emptyFolder")}</p>;
  return (
    <ul className="rfb-list">
      {entries.map((entry) => (
        <li key={entry.path}>
          {entry.kind === "folder" ? (
            <button
              aria-label={localizer.message("ui.remoteLibrary.openNamed", { fileName: entry.name })}
              className="rfb-row is-folder"
              disabled={busy}
              type="button"
              onClick={() => onOpen(entry.path)}
            >
              <Folder aria-hidden="true" />
              <span className="rfb-name">{entry.name}</span>
              <ChevronRight aria-hidden="true" />
            </button>
          ) : (
            <div className="rfb-row is-existing">
              <File aria-hidden="true" />
              <span className="rfb-name">{entry.name}</span>
              <span className="rfb-details">
                <span className="rfb-size mono">{entry.size === null ? "" : formatByteSize(entry.size)}</span>
              </span>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
};

const list = async (server: RemoteServer, path: string, signal: AbortSignal): Promise<Listing> => ({
  entries: await listRemoteFolder(sourceOf(server), path, signal),
  path,
});

/** The folder of the last save. If that folder is gone, the server's own folder. */
const listRemembered = (server: RemoteServer, signal: AbortSignal) => {
  const remembered = readRemoteSaveFolder(server);
  return list(server, remembered, signal).catch((reason: unknown) => {
    if (remembered && reason instanceof RemoteFetchError && reason.status === 404) return list(server, "", signal);
    throw reason;
  });
};

/** The open folder on the server, and the write into it. */
const useSaveFolder = (server: RemoteServer | null, name: string, data: Blob) => {
  const describeError = useDescribeRemoteError(WRITE_ERRORS);
  const [listing, setListing] = useState<Listing | null>(null);
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const { busy, cancel, error, run, setError } = useLatestRequest(describeError);

  const show = (load: (target: RemoteServer, signal: AbortSignal) => Promise<Listing>) => {
    if (!server) return;
    void run(async (signal) => {
      const next = await load(server, signal);
      if (!signal.aborted) setListing(next);
    });
  };

  const openRef = useRef(() => show(listRemembered));
  useEffect(() => {
    openRef.current();
  }, []);

  const save = () => {
    if (!(server && listing)) return;
    void run(async (signal) => {
      // A file that appeared after the listing is shown before it can be replaced.
      const fresh = await list(server, listing.path, signal);
      if (signal.aborted) return;
      setListing(fresh);
      if (!holds(listing, name) && holds(fresh, name)) return;
      await writeRemoteFile(sourceOf(server), { data, name, path: fresh.path }, signal);
      // A file list read for search before this write does not hold the new file.
      resetRemoteIndex();
      rememberRemoteSaveFolder(server, fresh.path);
      if (!signal.aborted) setSavedTo(fresh.path);
    });
  };

  return {
    abort: cancel,
    describeError,
    busy,
    error,
    listing,
    open: (path: string) => show((target, signal) => list(target, path, signal)),
    replaces: holds(listing, name),
    save,
    savedTo,
    setError,
  };
};

/** The server's folders, with the button that writes the file into the open one. */
const ServerFolder = ({
  folder,
  name,
  onChangeServer,
  rootUrl,
}: {
  folder: ReturnType<typeof useSaveFolder>;
  name: string;
  onChangeServer: () => void;
  rootUrl: string;
}) => {
  const localizer = useUiLocalizer();
  const headingId = useId();
  const { busy, error, listing, replaces } = folder;
  return (
    <section aria-busy={busy} aria-labelledby={headingId} className="rfb">
      <CompactBar
        busy={busy}
        headingId={headingId}
        onChangeServer={onChangeServer}
        onOpen={folder.open}
        // A failed first listing still needs its refresh button.
        path={listing?.path ?? (error ? "" : null)}
        rootUrl={rootUrl}
      />
      {error ? (
        <p className="rfb-note is-error" role="alert">
          {error}
        </p>
      ) : null}
      {listing ? <Entries busy={busy} entries={listing.entries} onOpen={folder.open} /> : null}
      {!listing && busy ? (
        <p className="rfb-note" role="status">
          {localizer.message("ui.player.loading")}
        </p>
      ) : null}
      <div className="rfb-foot">
        <span aria-live="polite" className="rfb-count">
          {replaces ? localizer.message("ui.remoteSave.replaces", { fileName: name }) : null}
        </span>
        <button className="btn primary" disabled={busy || !listing} type="button" onClick={folder.save}>
          {localizer.message(replaces ? "ui.remoteSave.replace" : "ui.remoteSave.save")}
        </button>
      </div>
    </section>
  );
};

/** Chooses where one exported save goes: a folder on the WebDAV server, or this device. */
const SaveToServerDialog = ({ request }: { request: SaveExport }) => {
  const localizer = useUiLocalizer();
  const [server] = useState(readRemoteServer);
  const name = toRemoteFileName(request.fileName);
  const folder = useSaveFolder(server, name, request.blob);
  const { savedTo } = folder;

  const download = () => {
    void triggerBrowserDownload(request.blob, request.fileName, { interactive: true })
      .then((saved) => {
        if (saved) request.settle(true);
      })
      .catch((reason: unknown) => folder.setError(folder.describeError(reason)));
  };

  const close = () => {
    folder.abort();
    request.settle(savedTo !== null);
  };

  const changeServer = () => {
    close();
    window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: REMOTE_SERVER_FIELD_ID }));
  };

  return (
    <Modal onClose={close} open title={localizer.message("ui.remoteSave.title")} variant="server-files-modal">
      {savedTo === null ? (
        <div className="rfb-stack">
          <p className="rfb-note">{localizer.message("ui.remoteSave.file", { fileName: name })}</p>
          <div className="rfb">
            <button className="rfb-row is-folder" type="button" onClick={download}>
              <MonitorSmartphone aria-hidden="true" />
              <span className="rfb-name">{localizer.message("ui.remoteSave.download")}</span>
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
          <ServerFolder folder={folder} name={name} onChangeServer={changeServer} rootUrl={server?.rootUrl ?? ""} />
        </div>
      ) : (
        <div className="rfb-stack">
          <p className="rfb-note" role="status">
            {localizer.message("ui.remoteSave.saved", { fileName: name, folder: `/${savedTo}` })}
          </p>
          <button className="btn primary" type="button" onClick={close}>
            {localizer.message("ui.remoteSave.done")}
          </button>
        </div>
      )}
    </Modal>
  );
};

export default SaveToServerDialog;
