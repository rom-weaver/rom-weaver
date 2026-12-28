import { useEffect, useRef, useSyncExternalStore } from "react";
import { readRemotePlay, subscribeRemotePlay, takeRemotePlay } from "../../lib/remote/remote-play-request.ts";
import { readRemotePassword, readRemoteServer } from "../../lib/remote/remote-server.ts";
import { type RemotePlayed, RemoteStatus, toPlayed, useRemoteRequests } from "./remote-download.tsx";

/** Downloads and starts a server file that Find or Identify asked the Emulator to play. */
const RemotePlayRequest = ({
  onPlay,
  onPlayStart,
}: {
  onPlay: (source: RemotePlayed) => Promise<unknown>;
  onPlayStart: () => AbortSignal;
}) => {
  const request = useSyncExternalStore(subscribeRemotePlay, readRemotePlay, readRemotePlay);
  const { cancel, clearDownload, download, error, fetchEntry, run } = useRemoteRequests("remote-play");
  const playRef = useRef<(() => void) | null>(null);
  playRef.current = () => {
    const server = readRemoteServer();
    const entry = takeRemotePlay();
    if (!(server && entry)) return;
    const parentSignal = onPlayStart();
    void run(async (signal) => {
      const source = await fetchEntry(server, readRemotePassword(), entry, signal);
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
