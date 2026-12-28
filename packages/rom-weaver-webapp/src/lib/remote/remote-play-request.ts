/** A server file asked for from outside the Emulator page, which takes it when it is on screen. */

import type { RemoteEntry } from "./remote-directory.ts";

let pending: RemoteEntry | null = null;
const listeners = new Set<() => void>();

const subscribeRemotePlay = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const readRemotePlay = () => pending;

const setPending = (entry: RemoteEntry | null) => {
  pending = entry;
  for (const listener of listeners) listener();
};

const requestRemotePlay = (entry: RemoteEntry) => setPending(entry);
const takeRemotePlay = (): RemoteEntry | null => {
  const entry = pending;
  if (entry) setPending(null);
  return entry;
};

export { readRemotePlay, requestRemotePlay, subscribeRemotePlay, takeRemotePlay };
