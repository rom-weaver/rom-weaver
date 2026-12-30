/**
 * Whether saves and settings sync with the WebDAV server, what was last synced, and what the sync has to tell the
 * visitor. Kept apart from the sync engine, so the app shell and Settings do not load it until it is needed.
 */

import type { MessageId } from "../../presentation/localization/catalog.ts";
import { areAlphaToolsEnabled } from "../alpha-tools.ts";
import { createLogger } from "../logging.ts";
import { canSaveToRemoteServer, readHostSaveFolder, readRemoteServer, type RemoteServer } from "./remote-server.ts";

const logger = createLogger("save-sync");
const SYNC_STORAGE_KEY = "rom-weaver-remote-sync";
const SYNC_FOLDER = "rom-weaver-sync/";

/** One file as this browser last saw both copies agree. */
type SyncCursor = {
  sha256: string;
  /** The server's ETag for those bytes, when it gives one. */
  stamp: string | null;
  /** A state slot deleted here, so the server's copy of it is not brought back. */
  deleted?: true;
};

type StoredSync = { account: string; cursors: Record<string, SyncCursor> };

type SaveSyncNotice = {
  kind: "conflict" | "error" | "synced";
  messageId: MessageId;
  values?: Record<string, string | number>;
  saveId?: string;
  at: number;
};

type SaveSyncConflict = {
  key: string;
  part: "sram" | "state" | "settings";
  slot?: number;
  saveId?: string;
  name?: string;
  serverChangedAt: number | null;
};

type SaveSyncChoice = "device" | "server" | "later";

type SaveSyncQuestion = {
  id: number;
  conflicts: SaveSyncConflict[];
  answer: (choice: SaveSyncChoice) => void;
};

const createStore = <T>(initial: T) => {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    read: () => value,
    set: (next: T) => {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

const enabledRevision = createStore(0);
const notice = createStore<SaveSyncNotice | null>(null);
const question = createStore<SaveSyncQuestion | null>(null);

/** The server that sync may use: WebDAV, behind alpha tools, like saving an export. */
const readSyncServer = (): RemoteServer | null => {
  const server = areAlphaToolsEnabled() ? readRemoteServer() : null;
  return canSaveToRemoteServer(server) ? server : null;
};

const accountOf = (server: RemoteServer) => JSON.stringify([server.rootUrl, server.username]);

/** The folder below the server address that holds the synced files. */
const syncFolderPath = (server: RemoteServer): string => {
  const saveFolder = readHostSaveFolder(server).replace(/^\/+|\/+$/g, "");
  return saveFolder ? `${saveFolder}/${SYNC_FOLDER}` : SYNC_FOLDER;
};

/** Sync belongs to one server and user name, so another one starts off. */
const readStored = (): StoredSync | null => {
  const server = readSyncServer();
  if (!server) return null;
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SYNC_STORAGE_KEY) ?? "null");
    if (!stored || typeof stored !== "object") return null;
    const { account, cursors } = stored as Partial<StoredSync>;
    if (account !== accountOf(server)) return null;
    return { account, cursors: cursors && typeof cursors === "object" ? cursors : {} };
  } catch (error) {
    logger.debug("sync state could not be read", { error: String(error) });
    return null;
  }
};

const writeStored = (stored: StoredSync | null) => {
  try {
    if (stored) localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(stored));
    else localStorage.removeItem(SYNC_STORAGE_KEY);
  } catch (error) {
    logger.debug("sync state could not be saved", { error: String(error) });
  }
};

const isSaveSyncEnabled = (): boolean => readStored() !== null;

const setSaveSyncEnabled = (enabled: boolean): void => {
  const server = readSyncServer();
  writeStored(enabled && server ? { account: accountOf(server), cursors: {} } : null);
  notice.set(null);
  enabledRevision.set(enabledRevision.read() + 1);
};

const readSyncCursor = (key: string): SyncCursor | undefined => readStored()?.cursors[key];

const writeSyncCursor = (key: string, cursor: SyncCursor): void => {
  const stored = readStored();
  if (!stored) return;
  stored.cursors[key] = cursor;
  writeStored(stored);
};

const publishSaveSyncNotice = (next: Omit<SaveSyncNotice, "at"> | null): void =>
  notice.set(next ? { ...next, at: Date.now() } : null);

let lastQuestionId = 0;

/** Asks which copy to keep. A new question ends an open one with "later", which changes nothing. */
const askSaveSyncChoice = (conflicts: SaveSyncConflict[]): Promise<SaveSyncChoice> => {
  question.read()?.answer("later");
  lastQuestionId += 1;
  const id = lastQuestionId;
  return new Promise((resolve) => {
    const current: SaveSyncQuestion = {
      answer: (choice) => {
        if (question.read() === current) question.set(null);
        resolve(choice);
      },
      conflicts,
      id,
    };
    question.set(current);
  });
};

export type { SaveSyncChoice, SaveSyncConflict, SaveSyncQuestion, SyncCursor };
let runningSaveId: string | undefined;

/** Names the save that a mounted player holds in memory, until the returned function runs. */
const holdRunningSave = (saveId: string) => {
  runningSaveId = saveId;
  return () => {
    if (runningSaveId === saveId) runningSaveId = undefined;
  };
};

const isRunningSave = (saveId: string | undefined) => saveId !== undefined && saveId === runningSaveId;

export {
  holdRunningSave,
  isRunningSave,
  askSaveSyncChoice,
  isSaveSyncEnabled,
  publishSaveSyncNotice,
  readSyncCursor,
  readSyncServer,
  setSaveSyncEnabled,
  syncFolderPath,
  writeSyncCursor,
};
export const subscribeSaveSyncEnabled = enabledRevision.subscribe;
export const readSaveSyncRevision = enabledRevision.read;
export const subscribeSaveSyncNotice = notice.subscribe;
export const readSaveSyncNotice = notice.read;
export const subscribeSaveSyncQuestion = question.subscribe;
export const readSaveSyncQuestion = question.read;
