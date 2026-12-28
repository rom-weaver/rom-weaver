/**
 * The list of every file on the visitor's server, which the search boxes read. It is built only when the visitor
 * searches, lives in memory until the page reloads, and is dropped when Settings changes the server.
 */

import { createLogger } from "../logging.ts";
import { listRemoteFiles, type RemoteEntry } from "./remote-directory.ts";
import { readRemotePassword, readRemoteServer, remoteAuthorization, subscribeRemoteServer } from "./remote-server.ts";

const logger = createLogger("remote-index");

type RemoteIndex = {
  status: "idle" | "scanning" | "ready" | "error";
  /** The last complete list. A new read keeps it until it ends. */
  files: readonly RemoteEntry[] | null;
  /** How far the running read got. */
  progress: { folders: number; files: number };
  skipped: number;
  truncated: boolean;
  error: unknown;
};

const IDLE: RemoteIndex = {
  error: null,
  files: null,
  progress: { files: 0, folders: 0 },
  skipped: 0,
  status: "idle",
  truncated: false,
};

let index = IDLE;
let running: AbortController | null = null;
const listeners = new Set<() => void>();

const publish = (next: RemoteIndex) => {
  index = next;
  for (const listener of listeners) listener();
};

const subscribeRemoteIndex = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const readRemoteIndex = () => index;

/** Stops a running read and keeps the list from before it. */
const cancelRemoteIndexScan = () => {
  if (!running) return;
  running.abort();
  running = null;
  publish({ ...index, status: index.files ? "ready" : "idle" });
};

const resetRemoteIndex = () => {
  running?.abort();
  running = null;
  publish(IDLE);
};
subscribeRemoteServer(resetRemoteIndex);

/** Reads every folder of the saved server, unless a read is already running. */
const scanRemoteIndex = async (): Promise<void> => {
  const server = readRemoteServer();
  if (!server || running) return;
  const controller = new AbortController();
  running = controller;
  publish({ ...index, error: null, progress: IDLE.progress, status: "scanning" });
  try {
    const tree = await listRemoteFiles(
      {
        authorization: remoteAuthorization(server, readRemotePassword()),
        kind: server.kind,
        rootUrl: server.rootUrl,
      },
      {
        onProgress: (progress) => {
          if (running === controller) publish({ ...index, progress });
        },
        signal: controller.signal,
      },
    );
    if (running !== controller) return;
    running = null;
    publish({ ...IDLE, files: tree.files, skipped: tree.skipped, status: "ready", truncated: tree.truncated });
  } catch (error) {
    if (running !== controller) return;
    running = null;
    // Stops the folder reads still running beside the one that failed.
    controller.abort();
    logger.debug("server could not be searched", { error: String(error) });
    publish({ ...index, error, status: "error" });
  }
};

export type { RemoteIndex };
export { cancelRemoteIndexScan, readRemoteIndex, resetRemoteIndex, scanRemoteIndex, subscribeRemoteIndex };
