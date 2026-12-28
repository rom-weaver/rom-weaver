/**
 * Where an exported save goes. With alpha tools on and a WebDAV server set up, the visitor chooses a
 * folder on it, or this device. Otherwise the save downloads as before.
 */

import { triggerBrowserDownload } from "../../platform/browser/browser-download.ts";
import { areAlphaToolsEnabled } from "../alpha-tools.ts";
import { canSaveToRemoteServer, readRemoteServer } from "./remote-server.ts";

type SaveExport = {
  /** Tells one export from the next, so the choice starts over for each. */
  id: number;
  blob: Blob;
  fileName: string;
  /** Ends the wait. False means the visitor closed the choice without saving. */
  settle: (delivered: boolean) => void;
};

let pending: SaveExport | null = null;
let lastId = 0;
const listeners = new Set<() => void>();
const subscribeSaveExport = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const readSaveExport = () => pending;

const show = (next: SaveExport | null) => {
  pending = next;
  for (const listener of listeners) listener();
};

const savesToServer = () => areAlphaToolsEnabled() && canSaveToRemoteServer(readRemoteServer());

/**
 * Resolves to whether the save reached the server or the device. A download that no server stands
 * in front of MUST stay the caller's first await, so an iOS share sheet still has its tap.
 */
const saveExportedFile = (
  blob: Blob,
  fileName: string,
  options: { interactive?: boolean } = { interactive: true },
): Promise<boolean> => {
  if (!savesToServer()) return triggerBrowserDownload(blob, fileName, options).then(() => true);
  pending?.settle(false);
  lastId += 1;
  const id = lastId;
  return new Promise((resolve) => {
    const current: SaveExport = {
      id,
      blob,
      fileName,
      settle: (delivered) => {
        if (pending === current) show(null);
        resolve(delivered);
      },
    };
    show(current);
  });
};

export type { SaveExport };
export { readSaveExport, saveExportedFile, savesToServer, subscribeSaveExport };
