/**
 * Server files asked for from one part of the app and handled in another: a file to ask the visitor about, and a
 * ROM for the Emulator, which takes it when it is on screen.
 */

import type { RemoteEntry } from "./remote-directory.ts";

const createPendingFile = () => {
  let pending: RemoteEntry | null = null;
  const listeners = new Set<() => void>();
  const set = (entry: RemoteEntry | null) => {
    pending = entry;
    for (const listener of listeners) listener();
  };
  return {
    read: () => pending,
    request: (entry: RemoteEntry) => set(entry),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    take: (): RemoteEntry | null => {
      const entry = pending;
      if (entry) set(null);
      return entry;
    },
  };
};

const play = createPendingFile();
const choice = createPendingFile();

const { read: readRemotePlay, request: requestRemotePlay, subscribe: subscribeRemotePlay, take: takeRemotePlay } = play;
const {
  read: readRemoteChoice,
  request: requestRemoteChoice,
  subscribe: subscribeRemoteChoice,
  take: clearRemoteChoice,
} = choice;

export {
  clearRemoteChoice,
  readRemoteChoice,
  readRemotePlay,
  requestRemoteChoice,
  requestRemotePlay,
  subscribeRemoteChoice,
  subscribeRemotePlay,
  takeRemotePlay,
};
