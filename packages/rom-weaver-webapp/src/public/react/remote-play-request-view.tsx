import { useEffect, useRef, useSyncExternalStore } from "react";
import { readRemotePlay, subscribeRemotePlay, takeRemotePlay } from "../../lib/remote/remote-play-request.ts";
import { readRemotePassword, readRemoteServer } from "../../lib/remote/remote-server.ts";
import { type RemotePlayed, RemoteStatus, toPlayed, useRemoteRequests } from "./remote-download.tsx";

/** Downloads and starts a server file that Find or Identify asked the Emulator to play. */
const RemotePlayRequest = ({
  gameId,
  onPlay,
  onPlayStart,
}: {
  /** The game in the player. A change drops the failure of an earlier server play. */
  gameId?: string | null;
  onPlay: (source: RemotePlayed) => Promise<unknown>;
  onPlayStart: () => AbortSignal;
}) => {
  const request = useSyncExternalStore(subscribeRemotePlay, readRemotePlay, readRemotePlay);
  const { cancel, clearDownload, clearError, download, error, fetchEntry, run } = useRemoteRequests("remote-play");
  const playRef = useRef<(() => void) | null>(null);
  playRef.current = () => {
    const server = readRemoteServer();
    const entry = takeRemotePlay();
    if (!(server && entry)) return;
    const parentSignal = onPlayStart();
    void run(async (signal) => {
      const source = await fetchEntry({ password: readRemotePassword(), server }, entry, signal);
      let accepted = false;
      try {
        if (signal.aborted) return;
        clearDownload();
        accepted = (await onPlay(toPlayed(source))) !== false;
      } finally {
        if (!accepted) await source.cleanup().catch(() => undefined);
      }
    }, parentSignal);
  };
  const shownGameIdRef = useRef(gameId);
  useEffect(() => {
    if (shownGameIdRef.current === gameId) return;
    shownGameIdRef.current = gameId;
    clearError();
  }, [clearError, gameId]);
  useEffect(() => {
    if (request) playRef.current?.();
  }, [request]);

  return download || error ? (
    <div className="rfb">
      <RemoteStatus download={download} error={error} onCancel={cancel} />
    </div>
  ) : null;
};

export { RemotePlayRequest };
