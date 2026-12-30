/**
 * Every PSP game shares one memory stick, as on the console. PPSSPP keeps its saves as folders of files in the
 * player's own file system. This keeps them as one zip in save storage, which sync handles like any in-game save.
 */
import { createLogger } from "../../lib/logging.ts";
import { sha256Hex } from "../../lib/identify/sha256-hex.ts";
import { createStoredZip, readStoredZip, type StoredZipEntry } from "../shared/stored-zip.ts";
import {
  isEmulatorSaveStorageEnabled,
  PSP_MEMORY_STICK_ID,
  PSP_SAVEDATA_DIR,
  readEmulatorSave,
  saveEmulatorSram,
  storeEmulatorSaveCopy,
} from "./emulator-saves.ts";

const logger = createLogger("psp-memory-stick");

// EmulatorJS stores the player's file system in the IndexedDB database of its mount point.
const PLAYER_FS_DATABASE = "/data/saves";
const PLAYER_FS_STORE = "FILE_DATA";
const PSP_MEMORY_STICK_LABEL = "PlayStation Portable memory stick";
/** The hash of the files that the player's file system and the stored zip last agreed on. */
const BASELINE_KEY = "rom-weaver-psp-memory-stick-baseline";
/** The conflicting copy that takes the player's files until they match the stored stick again. */
const CONFLICT_KEY = "rom-weaver-psp-memory-stick-conflict";
/** A running PSP player holds this, in any tab. The browser lets go of it when the player goes. */
const PSP_PLAYER_LOCK = "rom-weaver-psp-player";
const CAPTURE_LOCK = "rom-weaver-psp-memory-stick";

/** `path` is below the save folder. */
type PspSaveFile = StoredZipEntry;
/** What the player writes and removes so its files match the stored ones. */
type PspStickPlan = { write: PspSaveFile[]; remove: string[]; hash: string };

const isSavePath = (path: string): boolean =>
  path.split("/").every((part) => part !== "" && part !== "." && part !== "..") && path.includes("/");

const readPspStickFiles = (zip: Uint8Array): PspSaveFile[] | null => {
  const files = readStoredZip(zip);
  return files?.every(({ path }) => isSavePath(path)) ? files : null;
};

const isPspStickZip = (zip: Uint8Array): boolean => !!readPspStickFiles(zip)?.length;

const inTurn = <T>(action: () => Promise<T>): Promise<T> =>
  globalThis.navigator?.locks ? (navigator.locks.request(CAPTURE_LOCK, action) as Promise<T>) : action();

const stickUpdate = (gameId: string, data: Uint8Array) => ({
  data,
  gameId,
  gameName: gameId,
  label: PSP_MEMORY_STICK_LABEL,
});

/** Later changes of the same player's files update the one copy. */
const keepConflictingStick = async (zip: Uint8Array): Promise<void> => {
  const copyId = localStorage.getItem(CONFLICT_KEY);
  if (copyId) {
    await saveEmulatorSram(stickUpdate(copyId, zip));
    return;
  }
  localStorage.setItem(CONFLICT_KEY, await storeEmulatorSaveCopy(stickUpdate(PSP_MEMORY_STICK_ID, zip)));
  logger.warn("kept the player's PSP saves as a conflicting copy");
};

/**
 * Stores the files that the player's file system holds, when they changed there. They replace the stored stick only
 * when it is the one both last agreed on, and go to a conflicting copy otherwise. No files never replaces a stored
 * stick, as a cleared file system looks the same.
 */
const storeChangedFiles = async (files: readonly PspSaveFile[]): Promise<void> => {
  if (!files.length) return;
  const zip = createStoredZip(files);
  const hash = await sha256Hex(new Uint8Array(zip));
  const baseline = localStorage.getItem(BASELINE_KEY);
  const stored = (await readEmulatorSave(PSP_MEMORY_STICK_ID))?.sram;
  if (stored && hash === baseline) return;
  const storedHash = stored ? await sha256Hex(new Uint8Array(stored)) : null;
  if (storedHash === null || storedHash === hash || storedHash === baseline) {
    if (storedHash !== hash) await saveEmulatorSram(stickUpdate(PSP_MEMORY_STICK_ID, zip));
    localStorage.removeItem(CONFLICT_KEY);
  } else await keepConflictingStick(zip);
  localStorage.setItem(BASELINE_KEY, hash);
};

const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("The player's storage could not be read."));
  });

/** The saves in the player's stored file system, read without a player. */
const readStoredPlayerFiles = async (): Promise<PspSaveFile[]> => {
  if (typeof indexedDB === "undefined") return [];
  const request = indexedDB.open(PLAYER_FS_DATABASE);
  // No player has run yet. Creating the database here would take its setup away from the player.
  request.onupgradeneeded = () => request.transaction?.abort();
  const database = await requestResult(request).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  });
  if (!database) return [];
  try {
    if (!database.objectStoreNames.contains(PLAYER_FS_STORE)) return [];
    const store = database.transaction(PLAYER_FS_STORE).objectStore(PLAYER_FS_STORE);
    const range = IDBKeyRange.bound(PSP_SAVEDATA_DIR, `${PSP_SAVEDATA_DIR}\uffff`);
    const [keys, values] = await Promise.all([
      requestResult(store.getAllKeys(range)),
      requestResult<{ contents?: ArrayBufferView }[]>(store.getAll(range)),
    ]);
    // A folder has no contents.
    return values.flatMap(({ contents }, index) =>
      contents
        ? [
            {
              bytes: new Uint8Array(contents.buffer, contents.byteOffset, contents.byteLength).slice(),
              path: String(keys[index]).slice(PSP_SAVEDATA_DIR.length),
            },
          ]
        : [],
    );
  } finally {
    database.close();
  }
};

/** Whether a PSP game runs. Its file system MUST NOT fall behind the stored stick, so nothing replaces that. */
const isPspStickInPlayer = async (): Promise<boolean> => {
  const state = await globalThis.navigator?.locks?.query();
  return !!state?.held?.some(({ name }) => name === PSP_PLAYER_LOCK);
};

/**
 * Brings the stored stick up to date with the player's file system. Call before a sync reads it. A running player
 * reports its own changes, and its stored file system can lag behind them. A failure only warns, so that the sync of
 * other saves goes on.
 */
const capturePspMemoryStick = async (): Promise<void> => {
  if (!isEmulatorSaveStorageEnabled()) return;
  try {
    if (await isPspStickInPlayer()) return;
    await inTurn(async () => storeChangedFiles(await readStoredPlayerFiles()));
  } catch (error) {
    logger.warn("could not read the player's PSP saves", { error: String(error) });
  }
};

/** Stores the player's files, then says how to bring them up to the stored stick. `null` when they match. */
const loadPspMemoryStick = (playerFiles: readonly PspSaveFile[]): Promise<PspStickPlan | null> =>
  inTurn(async () => {
    if (!isEmulatorSaveStorageEnabled()) return null;
    const files = playerFiles.filter(({ path }) => isSavePath(path));
    await storeChangedFiles(files);
    const stored = (await readEmulatorSave(PSP_MEMORY_STICK_ID))?.sram;
    if (!stored) return null;
    const write = readPspStickFiles(stored);
    if (!write) throw new Error("The stored PSP memory stick cannot be read.");
    const hash = await sha256Hex(new Uint8Array(stored));
    if (files.length && (await sha256Hex(new Uint8Array(createStoredZip(files)))) === hash) return null;
    const kept = new Set(write.map(({ path }) => path));
    return { hash, remove: files.flatMap(({ path }) => (kept.has(path) ? [] : [path])), write };
  });

type PspStickHost = {
  load: typeof loadPspMemoryStick;
  /** Call once the player's stored files match the plan from `load`. */
  applied: (hash: string) => void;
  changed: (files: readonly PspSaveFile[]) => Promise<void>;
};

/** Gives PSP players the stored stick. */
const installPspMemoryStickHost = (): void => {
  const host = globalThis as typeof globalThis & { __romWeaverPspMemoryStick?: PspStickHost };
  host.__romWeaverPspMemoryStick ??= {
    applied: (hash) => {
      localStorage.removeItem(CONFLICT_KEY);
      localStorage.setItem(BASELINE_KEY, hash);
    },
    changed: async (playerFiles) => {
      if (!isEmulatorSaveStorageEnabled()) return;
      await inTurn(() => storeChangedFiles(playerFiles.filter(({ path }) => isSavePath(path))));
    },
    load: loadPspMemoryStick,
  };
};

export type { PspSaveFile };
export {
  capturePspMemoryStick,
  installPspMemoryStickHost,
  isPspStickInPlayer,
  isPspStickZip,
  loadPspMemoryStick,
  PSP_MEMORY_STICK_LABEL,
  PSP_PLAYER_LOCK,
};
