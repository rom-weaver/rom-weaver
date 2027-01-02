/** Getting a server file onto the device, for every surface that plays or adds one. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import type { RemoteEntry } from "../../lib/remote/remote-directory.ts";
import { fetchRemoteFile, RemoteFetchError, type RemoteFile } from "../../lib/remote/remote-file-fetch.ts";
import { hasRemoteKeptRecords, readRemoteKeptGameId, readRemoteKeptLookup } from "../../lib/remote/remote-kept.ts";
import { remoteAuthorization, type RemoteServer } from "../../lib/remote/remote-server.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { listKeptRoms, readKeptRom } from "../../storage/browser/kept-roms.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { StorageFullRecovery } from "./storage-full-recovery.tsx";

const KEPT_CHANGED_EVENT = "rom-weaver-kept-roms-changed";

type Download = { path: string; name: string; loadedBytes: number; totalBytes: number | null };

/** A file on the device. `kept` marks the copy under Kept ROMs, which needs no new copy there. */
type RemoteSourceFile = Pick<RemoteFile, "cleanup" | "file"> & { entry: RemoteEntry; kept: boolean };

/** What the player gets: the file, and how to free it. */
type RemotePlayed = Omit<RemoteSourceFile, "cleanup"> & { dispose: () => Promise<void> };

const toPlayed = ({ cleanup, ...source }: RemoteSourceFile): RemotePlayed => ({ ...source, dispose: cleanup });

/** Finds a server file's kept ROM, if the file is unchanged and the copy remains. */
const useKeptRemoteFiles = () => {
  const [keptSizes, setKeptSizes] = useState<ReadonlyMap<string, number>>(new Map());
  useEffect(() => {
    let live = true;
    const read = () => {
      // Listing kept ROMs starts a storage worker. Visitors who never played a server file do not need it.
      if (!hasRemoteKeptRecords()) return;
      listKeptRoms().then(
        (roms) => {
          if (live)
            setKeptSizes(new Map(roms.filter((rom) => rom.status === "ready").map((rom) => [rom.gameId, rom.size])));
        },
        // Without the list, every file downloads again.
        () => undefined,
      );
    };
    read();
    window.addEventListener(KEPT_CHANGED_EVENT, read);
    return () => {
      live = false;
      window.removeEventListener(KEPT_CHANGED_EVENT, read);
    };
  }, []);
  return useMemo(() => readRemoteKeptLookup(keptSizes), [keptSizes]);
};

type MessageId = Parameters<Localizer["message"]>[0];

/** The words for a failed request, which differ between reading from a server and writing to it. */
type RemoteErrorMessages = { blocked: MessageId; byStatus: Readonly<Record<number, MessageId>> };

const READ_ERRORS: RemoteErrorMessages = {
  blocked: "ui.remoteLibrary.error.blocked",
  byStatus: { 401: "ui.remoteLibrary.error.denied", 403: "ui.remoteLibrary.error.denied" },
};

const useDescribeRemoteError = (messages: RemoteErrorMessages = READ_ERRORS) => {
  const localizer = useUiLocalizer();
  return useCallback(
    (reason: unknown) => {
      if (!(reason instanceof RemoteFetchError)) return reason instanceof Error ? reason.message : String(reason);
      if (reason.kind === "blocked") return localizer.message(messages.blocked);
      const byStatus = reason.status === null ? undefined : messages.byStatus[reason.status];
      return byStatus ? localizer.message(byStatus) : reason.message;
    },
    [localizer, messages],
  );
};

/** The saved server and the password for it. */
type RemoteSignIn = { server: RemoteServer; password: string };

/** One request at a time: a newer one replaces it, and unmounting ends it. `onSettled` follows the last one. */
const useLatestRequest = (describeError: (reason: unknown) => string, onSettled?: () => void) => {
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

  const cancel = useCallback(() => abortRef.current?.abort(), []);

  const run = async (action: (signal: AbortSignal) => Promise<void>, parentSignal?: AbortSignal) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError("");
    const signal = parentSignal ? AbortSignal.any([controller.signal, parentSignal]) : controller.signal;
    try {
      await action(signal);
    } catch (reason) {
      // A cancelled request has nothing to report, whatever it threw.
      if (mountedRef.current && !signal.aborted) setError(describeError(reason));
    } finally {
      if (abortRef.current === controller && mountedRef.current) {
        abortRef.current = null;
        setBusy(false);
        onSettled?.();
      }
    }
  };

  return { busy, cancel, error, run, setError };
};

/** One request at a time, with the progress of the file being downloaded. A newer request replaces it. */
const useRemoteRequests = (activityKey: string) => {
  const describeError = useDescribeRemoteError();
  const keptGameId = useKeptRemoteFiles();
  const [download, setDownload] = useState<Download | null>(null);
  const clearDownload = useCallback(() => setDownload(null), []);
  const { busy, cancel, error, run, setError } = useLatestRequest(describeError, clearDownload);
  // An app update reloads an idle hidden page, which would end a download.
  const downloading = download !== null;
  useEffect(() => {
    setWorkbenchActivity(activityKey, {
      downloading,
      state: downloading ? "staging" : "idle",
      tool: "remote file",
    });
    return () => setWorkbenchActivity(activityKey, { state: "idle" });
  }, [activityKey, downloading]);

  /** The kept copy when there is one, else a download. */
  const fetchEntry = async (
    { password, server }: RemoteSignIn,
    entry: RemoteEntry,
    signal: AbortSignal,
  ): Promise<RemoteSourceFile> => {
    // Read here, since a page that just opened has not loaded the on-screen list.
    const gameId = readRemoteKeptGameId(entry);
    if (gameId) {
      // A kept copy that the browser removed or cannot read is downloaded again.
      const copy = await readKeptRom(gameId, signal).catch(() => undefined);
      // Another file of this game, such as its archive, may have replaced the copy.
      if (copy && copy.file.size === entry.size) return { cleanup: copy.dispose, entry, file: copy.file, kept: true };
      await copy?.dispose().catch(() => undefined);
      signal.throwIfAborted();
    }
    setDownload({ loadedBytes: 0, name: entry.name, path: entry.path, totalBytes: entry.size });
    const source = await fetchRemoteFile(entry.url, {
      authorization: remoteAuthorization(server, password),
      fallbackFileName: entry.name,
      // The visitor picked a file of a listed size; a disc image can pass the limit for link downloads.
      maxBytes: Number.POSITIVE_INFINITY,
      onProgress: ({ loadedBytes, totalBytes }) => {
        if (!signal.aborted) setDownload({ loadedBytes, name: entry.name, path: entry.path, totalBytes });
      },
      signal,
    });
    return { cleanup: source.cleanup, entry, file: source.file, kept: false };
  };

  const clearError = useCallback(() => setError(""), [setError]);

  return { busy, cancel, clearDownload, clearError, download, error, fetchEntry, keptGameId, run };
};

/** The failure or the running download, above the list that started it. */
const RemoteStatus = ({
  download,
  error,
  onCancel,
}: {
  download: Download | null;
  error: string;
  onCancel: () => void;
}) => {
  const localizer = useUiLocalizer();
  return (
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
          <button className="btn slim ghost" type="button" onClick={onCancel}>
            {localizer.message("ui.remoteLibrary.cancel")}
          </button>
        </div>
      ) : null}
    </>
  );
};

export {
  type RemotePlayed,
  type RemoteSourceFile,
  RemoteStatus,
  toPlayed,
  useDescribeRemoteError,
  type RemoteErrorMessages,
  useKeptRemoteFiles,
  useLatestRequest,
  useRemoteRequests,
};
