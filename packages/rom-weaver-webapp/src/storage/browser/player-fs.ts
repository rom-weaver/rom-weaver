/**
 * Reads saves from the player's own file system without a player. EmulatorJS stores it in the IndexedDB database of
 * its mount point.
 */
import { createLogger } from "../../lib/logging.ts";
import {
  isEmptySram,
  isEmulatorSaveInPlayer,
  isEmulatorSaveStorageEnabled,
  isGameCubeCard,
  readEmulatorSave,
  saveEmulatorSram,
} from "./emulator-saves.ts";

const logger = createLogger("player-fs");

const PLAYER_FS_DATABASE = "/data/saves";
const PLAYER_FS_STORE = "FILE_DATA";
/** The dolphin core keeps each game's memory card here, named after the game's SHA-1. */
const GAMECUBE_CARD_PATH = /^([0-9a-f]{40})\.srm$/;
const GAMECUBE_CARD_DIR = "/data/saves/dolphin-emu/";

type PlayerFile = { path: string; bytes: Uint8Array };

const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("The player's storage could not be read."));
  });

/** The files below `folder` whose path there passes `wanted`. */
const readPlayerFiles = async (folder: string, wanted: (path: string) => boolean): Promise<PlayerFile[]> => {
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
    const store = () => database.transaction(PLAYER_FS_STORE).objectStore(PLAYER_FS_STORE);
    const keys = await requestResult(store().getAllKeys(IDBKeyRange.bound(folder, `${folder}\uffff`)));
    const paths = keys.map(String).filter((key) => key.startsWith(folder) && wanted(key.slice(folder.length)));
    const open = store();
    const values = await Promise.all(
      paths.map((key) => requestResult<{ contents?: ArrayBufferView } | undefined>(open.get(key))),
    );
    // A folder has no contents.
    return values.flatMap((value, index) => {
      const contents = value?.contents;
      const path = paths[index];
      if (!(contents && path)) return [];
      const bytes = new Uint8Array(contents.buffer, contents.byteOffset, contents.byteLength).slice();
      return [{ bytes, path: path.slice(folder.length) }];
    });
  } finally {
    database.close();
  }
};

/**
 * Stores each GameCube card that holds saves and that only the player's file system has, so that a sync cannot replace
 * it unseen. Call before a sync reads or writes a card. A failure only warns, so that the sync of other saves goes on.
 */
const captureGameCubeCards = async (): Promise<void> => {
  if (!isEmulatorSaveStorageEnabled()) return;
  try {
    for (const { bytes, path } of await readPlayerFiles(GAMECUBE_CARD_DIR, (name) => GAMECUBE_CARD_PATH.test(name))) {
      const saveId = GAMECUBE_CARD_PATH.exec(path)?.[1];
      const hasSaves = isGameCubeCard(bytes) && !isEmptySram(bytes);
      // A mounted player stores its own card. A record it has not read would turn its next save into a conflict.
      if (!(saveId && hasSaves) || isEmulatorSaveInPlayer(saveId)) continue;
      const record = await readEmulatorSave(saveId);
      if (record?.sram) continue;
      const name = record?.label ?? saveId;
      await saveEmulatorSram({ data: bytes, gameId: saveId, gameName: record?.gameName ?? name, label: name });
    }
  } catch (error) {
    logger.warn("could not read the player's GameCube cards", { error: String(error) });
  }
};

export { captureGameCubeCards, readPlayerFiles };
