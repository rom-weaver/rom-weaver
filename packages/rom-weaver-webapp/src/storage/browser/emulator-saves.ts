import { bytesToBase64, readLeftCopy, removeLeftCopy, writeLeftCopy } from "./emulator-left-copy.ts";
import { isRecord } from "./emulator-settings-schema.ts";
import {
  EMULATOR_SAVES_CHANGED_EVENT,
  EMULATOR_STATE_SLOTS,
  EMULATOR_STATES_CHANGED_EVENT,
  MAX_STATE_FILE_BYTES,
  readPlayerPreferences,
} from "./emulator-state-slots.ts";
import { packState, unpackState } from "./emulator-packed-states.ts";
import { bytesEqual } from "../../lib/bytes-equal.ts";
import { createLogger, logStep } from "../../lib/logging.ts";

/**
 * The EmulatorJS document bridge sends state and in-game save (SRAM) bytes to this store through save/load callbacks.
 * The store also retains display labels and accepts supported older save exports.
 */

const logger = createLogger("emulator-saves");
const DATABASE_NAME = "rom-weaver-emulator-saves";
/** Version 6 adds `recent-saves`. Version 5 databases exist without it, so it needs an upgrade of its own. */
const DATABASE_VERSION = 6;
const STORE_NAME = "games";
/**
 * Slots 2 and up keep their save-state bytes here, and all slots their thumbnails, outside the game's record, which every
 * SRAM write rewrites.
 */
const STATE_STORE_NAME = "state-slots";
/** The bytes of recent in-game saves and, per record, which of them it lists. */
const RECENT_STORE_NAME = "recent-saves";
const PENDING_TEST_SAVE_STORE_NAME = "pending-test-save";
/**
 * Two kinds of held save never share a slot: the Save editor's edit waiting to be tested (`handoff`, key
 * `current` for saves staged before slots existed) and a save the visitor dropped without its ROM, kept in its own format until a game says what to convert it to.
 */
const PENDING_TEST_SAVE_KEYS = { dropped: "dropped", handoff: "current" } as const;
const MESSAGE_SOURCE = "rom-weaver-emulator";
const SAVE_FORMAT = "rom-weaver-emulator-save";
const SAVE_FORMAT_VERSION = 3;
/** Written only for a save with states past slot 1, so other exports still import into older builds. */
const SLOTS_FORMAT_VERSION = 4;
const SUPPORTED_SAVE_FORMAT_VERSIONS: readonly number[] = [1, 2, SAVE_FORMAT_VERSION, SLOTS_FORMAT_VERSION];
const MAX_IMPORT_BYTES = 128 * 1024 * 1024;
const MAX_LABEL_LENGTH = 255;
const IMPORTED_SAVE_LABEL = "Imported save";
/** Every PS2 game shares one memory card, as on the console, stored as SRAM under this key. */
const PS2_MEMORY_CARD_ID = "ps2-memory-card";
const PS2_MEMORY_CARD_LABEL = "PlayStation 2 memory card";
/** Every PSP game shares one memory stick, stored as SRAM under this key. */
const PSP_MEMORY_STICK_ID = "psp-memory-stick";
/** Where PPSSPP keeps its saves, in the file system that EmulatorJS stores for it. */
const PSP_SAVEDATA_DIR = "/data/saves/PPSSPP/PSP/SAVEDATA/";
/** PCSX2's 8 MB card with ECC: 16,384 pages of 528 bytes. */
const PS2_MEMORY_CARD_BYTES = 8_650_752;
const PS2_MEMORY_CARD_MAGIC = "Sony PS2 Memory Card Format ";

const assertPs2MemoryCard = (bytes: Uint8Array) => {
  if (bytes.byteLength !== PS2_MEMORY_CARD_BYTES) {
    throw new Error(`A PS2 memory card has ${PS2_MEMORY_CARD_BYTES} bytes; this file has ${bytes.byteLength}.`);
  }
};

const savePreviews = new Map<string, Uint8Array>();
/** Games whose copied save was undone while a player still holds it. The next player to load the save ends this. */
const undoneCopies = new Set<string>();

const setEmulatorSavePreview = (gameId: string, bytes: Uint8Array) => {
  savePreviews.set(gameId, new Uint8Array(bytes));
};

const readEmulatorSavePreview = (gameId: string): Uint8Array | undefined => savePreviews.get(gameId);

const clearEmulatorSavePreview = (gameId: string) => {
  savePreviews.delete(gameId);
  stagedCardFiles.delete(gameId);
};

/** One save of a GameCube card. `path` is under Dolphin's `GC` folder. */
type EmulatorCardFile = { bytes: Uint8Array; path: string };
type StagedCardFiles = { files: readonly EmulatorCardFile[]; keep: boolean };
type EmulatorCardFiles = { get: (gameId: string) => StagedCardFiles | null; stored: (gameId: string) => void };

/** The saves that each GameCube player puts on its card before the core starts and reads it. */
const stagedCardFiles = new Map<string, StagedCardFiles>();

/** With save storage off, the player keeps the files only while the game runs. */
const stageEmulatorCardFiles = (gameId: string, files: readonly EmulatorCardFile[], isPreview: boolean) => {
  stagedCardFiles.set(gameId, { files, keep: saveStorageEnabled && !isPreview });
  const host = globalThis as typeof globalThis & { __romWeaverEmulatorCardFiles?: EmulatorCardFiles };
  host.__romWeaverEmulatorCardFiles ??= {
    get: (id) => stagedCardFiles.get(id) ?? null,
    // The player's own storage has them now, and a restart MUST NOT take them for another copy.
    stored: (id) => stagedCardFiles.delete(id),
  };
  logger.debug("staged GameCube saves for the player", { files: files.length, gameId, isPreview });
};

/**
 * `gameId` and `gameName` hold the ROM SHA-1. `label` is display metadata only.
 */
/** What the record keeps about one state slot; `key` names its entry in the state store. */
type EmulatorStateSlotMeta = { slot: number; size: number; savedAt: number; key?: string };

/** A state slot with its bytes, as an export file carries it; slot 1's bytes are the record's `state`. */
type EmulatorStateSlotData = { slot: number; savedAt: number; state?: Uint8Array; thumbnail?: Uint8Array };

/** One occupied slot, for the player's slot list. */
type EmulatorStateSlot = { slot: number; size: number; savedAt?: number; thumbnail?: Uint8Array };

type StoredStateBlob = { data?: Uint8Array; thumbnail?: Uint8Array };

/** What the record keeps about one recent in-game save. `key` names its bytes in the recent store. */
type EmulatorRecentSaveMeta = { key: string; savedAt: number; copied?: true };

/** One recent in-game save with its bytes. */
type EmulatorRecentSave = EmulatorRecentSaveMeta & { data: Uint8Array; inUse: boolean };

/** The place in a game, kept apart from the numbered slots until the next one is taken. */
type EmulatorStopStateMeta = {
  key: string;
  savedAt: number;
  size: number;
  /** A sync replaced the in-game save after this place was taken. */
  outdated?: true;
  /** The app took this place by itself, without a Stop. */
  auto?: true;
  /** The emulator build that made the state. Another build's cores may refuse it. */
  build?: string;
};

type StoredState = { data: Uint8Array; thumbnail?: Uint8Array; savedAt: number };

type EmulatorStopState = StoredState & {
  key: string;
  isAuto: boolean;
  /** The in-game save changed after this place was taken. */
  isOutdated: boolean;
  isOtherBuild: boolean;
};

type EmulatorSaveRecord = {
  gameId: string;
  gameName: string;
  label: string;
  state?: Uint8Array;
  slots?: EmulatorStateSlotMeta[];
  /** Only on a record read from or written to an export file; never stored. */
  slotData?: EmulatorStateSlotData[];
  conflictCopy?: boolean;
  sram?: Uint8Array;
  /** Recent in-game saves, newest first. */
  recent?: EmulatorRecentSaveMeta[];
  stop?: EmulatorStopStateMeta;
  /** The place that `stop` took over from in a game that did not go on from it, so a fresh start loses nothing. */
  earlier?: EmulatorStopStateMeta;
  /** Names the game that the ROM is a version of, so another version can offer a copy of this save. */
  gameKey?: string;
  updatedAt: number;
};

type EmulatorSaveUpdate = {
  data: Uint8Array;
  gameId: string;
  gameName: string;
  label: string;
};

type EmulatorSavePart = "sram" | "state";

type EmulatorSavePartImport = {
  data: Blob | ArrayBuffer | ArrayBufferView;
  part: EmulatorSavePart;
  sha1: string;
  /** Where an imported save state goes; 1 when unset. */
  slot?: number;
};

type PendingSaveSlot = keyof typeof PENDING_TEST_SAVE_KEYS;

/** A save dropped without its ROM has no `platform` or `gameId`; its file name may still name the system. */
type PendingTestSave = {
  bytes: Uint8Array;
  fileName: string;
  platform?: string;
  gameId?: string;
  romSha1?: string;
  updatedAt: number;
  /** Which kind of hold this is. Set on reads; staging takes it as input. */
  slot?: PendingSaveSlot;
  /** Held only in this page because save storage was off, so a reload loses it. */
  memoryOnly?: true;
};

type SerializedEmulatorSave = {
  conflictCopy?: boolean;
  format: typeof SAVE_FORMAT;
  version: typeof SAVE_FORMAT_VERSION | typeof SLOTS_FORMAT_VERSION;
  gameId: string;
  gameName: string;
  label: string;
  state?: string;
  sram?: string;
  slots?: { slot: number; savedAt: number; state?: string; thumbnail?: string }[];
};

type EmulatorSaveMessage = {
  source: typeof MESSAGE_SOURCE;
  kind: "ready" | "request-load-sram" | "request-load-state" | "save-sram" | "save-state" | "settle-sram";
  /** The player keeps a list of recent in-game saves for this game. */
  history?: boolean;
  /** A loaded state brought this save back, so the one it replaces is listed first. */
  replaced?: boolean;
  /** Set by the app's player controls; EmulatorJS's own callbacks omit it, which means slot 1. */
  slot?: number;
  thumbnail?: unknown;
  gameId: string;
  gameName?: string;
  gameLabel?: string;
  data?: ArrayBuffer | ArrayBufferView | null;
};

let saveStorageEnabled = true;
const memoryPendingTestSaves = new Map<PendingSaveSlot, PendingTestSave>();

const storageUnavailable = () => new Error("Emulator save storage is unavailable in this browser.");

const assertStorage = (): IDBFactory => {
  if (typeof indexedDB === "undefined") throw storageUnavailable();
  return indexedDB;
};

const requestError = (request: IDBRequest): Error =>
  request.error instanceof Error ? request.error : new Error("Emulator save storage request failed.");

const openDatabase = (): Promise<IDBDatabase> => {
  const factory = assertStorage();
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DATABASE_NAME, DATABASE_VERSION);
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
      if (!request.result.objectStoreNames.contains(PENDING_TEST_SAVE_STORE_NAME)) {
        request.result.createObjectStore(PENDING_TEST_SAVE_STORE_NAME);
      }
      if (!request.result.objectStoreNames.contains(STATE_STORE_NAME)) {
        request.result.createObjectStore(STATE_STORE_NAME);
      }
      if (!request.result.objectStoreNames.contains(RECENT_STORE_NAME)) {
        request.result.createObjectStore(RECENT_STORE_NAME);
      }
    };
    let settled = false;
    // Without this, a tab holding an older connection open leaves the upgrade
    // blocked and this promise pending forever. Rejecting does not cancel the
    // open, so `onsuccess` still fires once the other tab goes away - close
    // that connection rather than leaking one per blocked attempt.
    request.onblocked = () => {
      settled = true;
      reject(new Error("Emulator save storage is upgrading in another tab. Close the other ROM Weaver tabs."));
    };
    request.onerror = () => {
      settled = true;
      reject(requestError(request));
    };
    request.onsuccess = () => {
      const database = request.result;
      // A connection left open here would block the next version bump.
      database.onversionchange = () => database.close();
      if (settled) {
        database.close();
        return;
      }
      settled = true;
      resolve(database);
    };
  });
};

/**
 * RetroArch's own save folder: its database takes the folder's name, and each key the file's whole path.
 * A game started without an app save loads its file here, named after the game's SHA-1.
 */
const RETROARCH_SAVE_FOLDER = "/data/saves";

const isBuiltinRecord = (databaseName: string, key: IDBValidKey, { gameId, gameName }: EmulatorSaveRecord): boolean => {
  if (databaseName === "EmulatorJS-states") return key === `${gameName}.state`;
  if (typeof key !== "string") return false;
  // Else the next sync brings the deleted memory stick back.
  if (gameId === PSP_MEMORY_STICK_ID) return key.startsWith(PSP_SAVEDATA_DIR);
  // This folder holds every game's save. Only a file with this game's exact name may go.
  if (databaseName === RETROARCH_SAVE_FOLDER) return key.slice(key.lastIndexOf("/") + 1).startsWith(`${gameId}.`);
  return key.includes(gameName);
};

const deleteBuiltinRecords = async (record: EmulatorSaveRecord): Promise<void> => {
  const factory = assertStorage();
  const databaseNames = new Set<string>(["EmulatorJS-states"]);
  const databases = (factory as IDBFactory & { databases?: () => Promise<IDBDatabaseInfo[]> }).databases;
  if (databases) {
    for (const database of await databases.call(factory)) {
      if (database.name === RETROARCH_SAVE_FOLDER || database.name?.startsWith("EM_FS_"))
        databaseNames.add(database.name);
    }
  } else databaseNames.add(RETROARCH_SAVE_FOLDER);
  const currentPath = typeof location === "undefined" ? "/" : location.pathname;
  databaseNames.add(`EM_FS_${currentPath}`);
  await Promise.all(
    [...databaseNames].map(
      (databaseName) =>
        new Promise<void>((resolve, reject) => {
          const request = factory.open(databaseName);
          request.onerror = () => reject(requestError(request));
          request.onupgradeneeded = () => undefined;
          request.onsuccess = () => {
            const database = request.result;
            const storeName = databaseName === "EmulatorJS-states" ? "states" : "FILE_DATA";
            if (!database.objectStoreNames.contains(storeName)) {
              database.close();
              resolve();
              return;
            }
            const transaction = database.transaction(storeName, "readwrite");
            const store = transaction.objectStore(storeName);
            const keysRequest = store.getAllKeys();
            keysRequest.onerror = () => reject(requestError(keysRequest));
            keysRequest.onsuccess = () => {
              const keys = keysRequest.result.filter((key) => isBuiltinRecord(databaseName, key, record));
              for (const key of keys) store.delete(key);
              if (databaseName === "EmulatorJS-states") {
                const bookkeepingRequest = store.get("?EJS_KEYS!");
                bookkeepingRequest.onsuccess = () => {
                  if (!Array.isArray(bookkeepingRequest.result)) return;
                  store.put(
                    bookkeepingRequest.result.filter((key) => !keys.includes(key)),
                    "?EJS_KEYS!",
                  );
                };
              }
            };
            transaction.onerror = () => reject(transaction.error || new Error("Emulator save cleanup failed."));
            transaction.oncomplete = () => {
              database.close();
              resolve();
            };
          };
        }),
    ),
  );
};

const runTransaction = async <T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T> | void,
  storeName = STORE_NAME,
): Promise<T | undefined> => {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(storeName, mode);
      const request = operation(transaction.objectStore(storeName));
      if (request) {
        request.onerror = () => reject(requestError(request));
        request.onsuccess = () => undefined;
      }
    } catch (error) {
      database.close();
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    transaction.onerror = () => reject(transaction.error || new Error("Emulator save transaction failed."));
    transaction.onabort = () => reject(transaction.error || new Error("Emulator save transaction was aborted."));
    transaction.oncomplete = () => {
      database.close();
      resolve(undefined);
    };
  });
};

const readTransaction = async <T>(
  operation: (store: IDBObjectStore) => IDBRequest<T>,
  storeName = STORE_NAME,
): Promise<T | undefined> => {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction;
    let request: IDBRequest<T>;
    try {
      transaction = database.transaction(storeName, "readonly");
      request = operation(transaction.objectStore(storeName));
    } catch (error) {
      database.close();
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    request.onerror = () => reject(requestError(request));
    request.onsuccess = () => resolve(request.result);
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => reject(transaction.error || new Error("Emulator save transaction failed."));
    transaction.onabort = () => reject(transaction.error || new Error("Emulator save transaction was aborted."));
  });
};

const copyBytes = (value: ArrayBuffer | ArrayBufferView | null | undefined): Uint8Array | undefined => {
  if (value === null || value === undefined) return undefined;
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  }
  return undefined;
};

/** Like `copyBytes`, on the same memory. */
const viewBytes = (value: EmulatorSaveMessage["data"]): Uint8Array | undefined => {
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return value ? new Uint8Array(value) : undefined;
};

const copyRecord = (record: EmulatorSaveRecord): EmulatorSaveRecord => ({
  gameId: record.gameId,
  gameName: record.gameName,
  label: record.label,
  ...(record.state ? { state: copyBytes(record.state) } : {}),
  ...(record.sram ? { sram: copyBytes(record.sram) } : {}),
  ...(record.slots?.length ? { slots: record.slots.map((meta) => ({ ...meta })) } : {}),
  ...(record.recent?.length ? { recent: record.recent.map((meta) => ({ ...meta })) } : {}),
  ...(record.stop ? { stop: { ...record.stop } } : {}),
  ...(record.earlier ? { earlier: { ...record.earlier } } : {}),
  ...(record.gameKey ? { gameKey: record.gameKey } : {}),
  updatedAt: record.updatedAt,
});

const isStateSlot = (slot: unknown): slot is number =>
  Number.isInteger(slot) && (slot as number) >= 1 && (slot as number) <= EMULATOR_STATE_SLOTS;

const normalizeSlots = (value: unknown): EmulatorStateSlotMeta[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const meta = (entry || {}) as Partial<EmulatorStateSlotMeta>;
    const { slot } = meta;
    if (!isStateSlot(slot) || (slot > 1 && typeof meta.key !== "string")) return [];
    return [
      {
        slot,
        size: typeof meta.size === "number" ? meta.size : 0,
        savedAt: typeof meta.savedAt === "number" ? meta.savedAt : 0,
        ...(typeof meta.key === "string" ? { key: meta.key } : {}),
      },
    ];
  });
};

/** Replaces one slot's entry and keeps the list in slot order. */
const withSlot = (slots: readonly EmulatorStateSlotMeta[], slot: number, meta?: EmulatorStateSlotMeta) =>
  [...slots.filter((entry) => entry.slot !== slot), ...(meta ? [meta] : [])].sort(
    (left, right) => left.slot - right.slot,
  );

const normalizeRecent = (value: unknown): EmulatorRecentSaveMeta[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const meta = (entry || {}) as Partial<EmulatorRecentSaveMeta>;
    if (typeof meta.key !== "string") return [];
    return [
      {
        key: meta.key,
        savedAt: typeof meta.savedAt === "number" ? meta.savedAt : 0,
        ...(meta.copied ? { copied: true as const } : {}),
      },
    ];
  });
};

const normalizeStop = (value: unknown): EmulatorStopStateMeta | undefined => {
  const meta = (value || {}) as Partial<EmulatorStopStateMeta>;
  if (typeof meta.key !== "string") return undefined;
  return {
    key: meta.key,
    savedAt: Number(meta.savedAt) || 0,
    size: Number(meta.size) || 0,
    ...(meta.outdated === true ? { outdated: true } : {}),
    ...(meta.auto === true ? { auto: true } : {}),
    ...(typeof meta.build === "string" ? { build: meta.build } : {}),
  };
};

/** The keys that a record holds in the state store. */
const slotKeys = (record: EmulatorSaveRecord | undefined): string[] => [
  ...(record?.slots?.flatMap((meta) => (meta.key ? [meta.key] : [])) ?? []),
  ...[record?.stop, record?.earlier].flatMap((place) => (place ? [place.key] : [])),
];

/** The keys that a record holds in the recent store. */
const recentKeys = (record: EmulatorSaveRecord | undefined): string[] => record?.recent?.map((meta) => meta.key) ?? [];

/** The key of the bytes that one slot holds in the state store, if it holds any there. */
const slotKey = (record: EmulatorSaveRecord | undefined, slot: number): string[] =>
  record?.slots?.flatMap((meta) => (meta.slot === slot && meta.key ? [meta.key] : [])) ?? [];

/** The slot list after writing `kind`; a state written without a slot drops slot 1's old details. */
const slotsAfterWrite = (previous: EmulatorSaveRecord | undefined, kind: "sram" | "state") => {
  const replacesState = kind === "state";
  const slots = replacesState ? withSlot(previous?.slots ?? [], 1) : (previous?.slots ?? []);
  return { field: slots.length ? { slots } : {}, replacedKeys: replacesState ? slotKey(previous, 1) : [] };
};

/** The record with a new state in one slot, where slot 1 is the record's `state`. */
const recordWithStateSlot = (
  previous: EmulatorSaveRecord | undefined,
  { gameId, gameName, label, slot, savedAt = Date.now() }: EmulatorSaveUpdate & { slot: number; savedAt?: number },
  data: Uint8Array,
  key: string | undefined,
): EmulatorSaveRecord => {
  return {
    ...previous,
    gameId,
    gameName,
    label,
    ...(slot === 1 ? { state: data } : {}),
    slots: withSlot(previous?.slots ?? [], slot, { slot, size: data.byteLength, savedAt, ...(key ? { key } : {}) }),
    updatedAt: Date.now(),
  };
};

const normalizeLabel = (label: unknown, fallback: string): string => {
  if (typeof label !== "string" || !label.trim()) return fallback;
  return label.slice(0, MAX_LABEL_LENGTH);
};

/** The saves a stored value holds, without empty parts. */
const normalizeParts = (record: Partial<EmulatorSaveRecord>) => {
  const state = copyBytes(record.state);
  const sram = copyBytes(record.sram);
  const slots = normalizeSlots(record.slots).filter((meta) => meta.slot > 1 || state);
  const recent = normalizeRecent(record.recent);
  const stop = normalizeStop(record.stop);
  const earlier = normalizeStop(record.earlier);
  return {
    ...(state ? { state } : {}),
    ...(sram ? { sram } : {}),
    ...(slots.length ? { slots } : {}),
    ...(recent.length ? { recent } : {}),
    ...(stop ? { stop } : {}),
    ...(earlier ? { earlier } : {}),
  };
};

/** Whether a record holds a save that an export file carries. A stop state and the recent list stay here. */
const hasExportableSave = ({ state, sram, slots }: Partial<EmulatorSaveRecord>) =>
  Boolean(state || sram || slots?.length);

/** A record that holds nothing is removed. */
const hasAnySave = (record: Partial<EmulatorSaveRecord>) =>
  hasExportableSave(record) || Boolean(record.recent?.length || record.stop || record.earlier);

const normalizeRecord = (value: unknown): EmulatorSaveRecord | undefined => {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Partial<EmulatorSaveRecord>;
  if (typeof record.gameId !== "string" || !record.gameId || typeof record.gameName !== "string") return undefined;
  const parts = normalizeParts(record);
  if (!Object.keys(parts).length) return undefined;
  return {
    gameId: record.gameId,
    gameName: record.gameName,
    label: normalizeLabel(record.label, record.gameName),
    ...parts,
    ...(typeof record.gameKey === "string" && record.gameKey ? { gameKey: record.gameKey } : {}),
    updatedAt: typeof record.updatedAt === "number" ? record.updatedAt : 0,
  };
};

type OnStored = (gameId: string) => void;

/** Puts a record that another one displaced under the first free `-conflict` key. Both stay available. */
const storeConflict = (
  store: IDBObjectStore,
  baseId: string,
  record: EmulatorSaveRecord,
  { onStored, reusesSameSram }: { onStored?: OnStored; reusesSameSram?: boolean } = {},
): void => {
  const storeAt = (index: number) => {
    const gameId = `${baseId}-conflict${index ? `-${index}` : ""}`;
    const request = store.get(gameId);
    request.onsuccess = () => {
      if (request.result !== undefined) {
        // A copy that already holds these bytes takes this player's saves, and stays as it is.
        if (reusesSameSram && record.sram && isSameSram(record.sram, normalizeRecord(request.result)?.sram)) {
          onStored?.(gameId);
          return;
        }
        storeAt(index + 1);
        return;
      }
      store.put(copyRecord({ ...record, gameId }), gameId);
      onStored?.(gameId);
    };
  };
  storeAt(0);
};

const conflictingCopyNames = (gameId: string, label: string) => ({
  gameName: `${gameId}-conflict`,
  label: `${label} (conflicting copy)`,
});

/** Keeps an in-game save that MUST NOT replace the stored one as a conflicting copy, and returns the copy's ID. */
const storeEmulatorSaveCopy = async ({ data, gameId, label }: EmulatorSaveUpdate): Promise<string> => {
  const copy = { gameId, ...conflictingCopyNames(gameId, label), sram: data, updatedAt: Date.now() };
  let copyId = "";
  await runTransaction("readwrite", (store) => {
    const onStored = (storedId: string) => {
      copyId = storedId;
    };
    storeConflict(store, gameId, copy, { onStored, reusesSameSram: true });
  });
  notifySaveSync({ gameId, kind: "sram-conflict" });
  return copyId;
};

/** The first record's states win; the second fills the slots the first leaves empty. */
const mergeSlots = (kept: EmulatorSaveRecord, other?: EmulatorSaveRecord): EmulatorStateSlotMeta[] => {
  const occupied = new Set([...(kept.slots ?? []).map((meta) => meta.slot), ...(kept.state ? [1] : [])]);
  return [...(kept.slots ?? []), ...(other?.slots ?? []).filter((meta) => !occupied.has(meta.slot))].sort(
    (left, right) => left.slot - right.slot,
  );
};

type SaveStores = { games: IDBObjectStore; states: IDBObjectStore; saves: IDBObjectStore };

/** Runs `operation` in one transaction over the records, the state blobs, and the recent saves. */
const runStateTransaction = async (
  operation: (stores: SaveStores, transaction: IDBTransaction) => void,
): Promise<void> => {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction;
    let failure: Error | undefined;
    const fail = () => {
      database.close();
      reject(failure || transaction.error || new Error("Emulator save transaction failed."));
    };
    try {
      transaction = database.transaction([STORE_NAME, STATE_STORE_NAME, RECENT_STORE_NAME], "readwrite");
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onerror = () => {
        failure ||= transaction.error || undefined;
      };
      transaction.onabort = fail;
      operation(
        {
          games: transaction.objectStore(STORE_NAME),
          saves: transaction.objectStore(RECENT_STORE_NAME),
          states: transaction.objectStore(STATE_STORE_NAME),
        },
        transaction,
      );
    } catch (error) {
      database.close();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
};

const CONFLICTING_COPY = /-conflict(-\d+)?$/;
const isConflictingCopy = (gameId: string) => CONFLICTING_COPY.test(gameId);

/**
 * Deletes the blobs of `gameId`'s record that no record names any more. Only a conflicting copy shares its blobs, with
 * the record it copied. That record can have moved to any other ID. Blobs that a copy did not make itself are therefore
 * looked for in every record.
 */
const deleteUnreferenced = (
  { games, blobs }: { games: IDBObjectStore; blobs: IDBObjectStore },
  {
    gameId,
    keys,
    keysOf = slotKeys,
  }: { gameId: string; keys: readonly string[]; keysOf?: (record: EmulatorSaveRecord | undefined) => string[] },
) => {
  if (!keys.length) return;
  const used = new Set<string>();
  const isInherited = isConflictingCopy(gameId) && keys.some((key) => !key.startsWith(`${gameId}/`));
  const request = games.getAllKeys();
  request.onsuccess = () => {
    const canName = (id: string) => isInherited || id === gameId || isConflictingCopy(id);
    const ids = request.result.filter((id) => typeof id === "string" && canName(id));
    let unread = ids.length;
    const deleteUnused = () => {
      for (const key of keys) {
        if (used.has(key)) continue;
        blobs.delete(key);
        blobs.delete(thumbnailKey(key));
      }
    };
    if (!unread) deleteUnused();
    for (const id of ids) {
      const read = games.get(id);
      read.onsuccess = () => {
        for (const key of keysOf(normalizeRecord(read.result))) used.add(key);
        unread -= 1;
        if (!unread) deleteUnused();
      };
    }
  };
};

const releaseStateBlobs = async (gameId: string, keys: readonly string[]): Promise<void> => {
  if (keys.length) {
    await runStateTransaction(({ games, states }) => deleteUnreferenced({ blobs: states, games }, { gameId, keys }));
  }
};

const createStateKey = (gameId: string, slot: number | string) =>
  `${gameId}/${slot}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** The key of the thumbnail copy of a state, which a list reads instead of the state. */
const thumbnailKey = (stateKey: string) => `${stateKey}#thumbnail`;

/** IndexedDB reads a value whole, so a blob with state bytes gets a second entry that holds only its thumbnail. */
const putStateBlob = (states: IDBObjectStore, key: string, blob: StoredStateBlob) => {
  states.put(blob, key);
  if (blob.data) states.put(blob.thumbnail ? { thumbnail: blob.thumbnail } : {}, thumbnailKey(key));
};

/** This page's choice when the browser cannot store it. */
let unstoredRecentSaveLimit: number | undefined;

const setEmulatorRecentSaveLimit = (limit: number | undefined) => {
  unstoredRecentSaveLimit = limit;
};

const recentSaveLimit = () => unstoredRecentSaveLimit ?? readPlayerPreferences().savesKept;

/** A save to put on a record's list. `move` gives a save that is already listed this newer time. */
type RecentAddition = { data: Uint8Array; savedAt: number; copied?: boolean; move?: boolean };

/** Calls `done` with the first listed save that holds exactly `data`, or with none. */
const findRecent = (
  saves: IDBObjectStore,
  { list, data }: { list: readonly EmulatorRecentSaveMeta[]; data: Uint8Array },
  done: (meta?: EmulatorRecentSaveMeta) => void,
): void => {
  const check = (index: number) => {
    const meta = list[index];
    if (!meta) {
      done();
      return;
    }
    const request = saves.get(meta.key);
    request.onsuccess = () => {
      const stored = copyBytes((request.result as { data?: Uint8Array } | undefined)?.data);
      if (stored && bytesEqual(stored, data)) done(meta);
      else check(index + 1);
    };
  };
  check(0);
};

type TrimmedSaves = { kept: EmulatorRecentSaveMeta[]; dropped: string[] };

/** Drops the oldest saves past the limit, but never the one in use. */
const trimRecent = (
  saves: IDBObjectStore,
  { list, inUse }: { list: EmulatorRecentSaveMeta[]; inUse: Uint8Array | undefined },
  done: (trimmed: TrimmedSaves) => void,
) => {
  const limit = recentSaveLimit();
  const over = list.slice(limit);
  const finish = (held?: EmulatorRecentSaveMeta) => {
    done({
      dropped: over.filter((meta) => meta !== held).map((meta) => meta.key),
      kept: [...list.slice(0, limit), ...(held ? [held] : [])],
    });
  };
  if (inUse && over.length) findRecent(saves, { data: inUse, list: over }, finish);
  else finish();
};

/**
 * Lists `additions` on `record`, writes it, and deletes the saves that fall off the list. All of it runs in the
 * caller's transaction. A save that no game has written to is not listed.
 */
const putRecordListing = (
  stores: SaveStores,
  record: EmulatorSaveRecord,
  { additions, done }: { additions: readonly RecentAddition[]; done?: () => void },
): void => {
  const [addition, ...rest] = additions;
  const list = record.recent ?? [];
  if (!addition) {
    trimRecent(stores.saves, { inUse: record.sram, list }, ({ kept, dropped }) => {
      stores.games.put(copyRecord({ ...record, recent: kept }), record.gameId);
      deleteUnreferenced(
        { blobs: stores.saves, games: stores.games },
        { gameId: record.gameId, keys: dropped, keysOf: recentKeys },
      );
      done?.();
    });
    return;
  }
  const next = (recent: EmulatorRecentSaveMeta[]) =>
    putRecordListing(
      stores,
      { ...record, recent: recent.sort((left, right) => right.savedAt - left.savedAt) },
      { additions: rest, done },
    );
  if (isEmptySram(addition.data)) {
    next([...list]);
    return;
  }
  findRecent(stores.saves, { data: addition.data, list }, (found) => {
    if (found) {
      const moved = addition.move ? { ...found, savedAt: addition.savedAt } : found;
      next(list.map((meta) => (meta === found ? moved : meta)));
      return;
    }
    const key = createStateKey(record.gameId, "sram");
    stores.saves.put({ data: copyBytes(addition.data) }, key);
    next([{ key, savedAt: addition.savedAt, ...(addition.copied ? { copied: true as const } : {}) }, ...list]);
  });
};

/**
 * The save that `next` takes the place of. It has to be listed before it is overwritten. The PS2 card keeps no list. A
 * hidden copy of it would cost 8 MB.
 */
const replacedSave = (previous: EmulatorSaveRecord | undefined, next: EmulatorSaveRecord): RecentAddition[] =>
  previous?.sram &&
  previous.gameId.replace(CONFLICTING_COPY, "") !== PS2_MEMORY_CARD_ID &&
  !(next.sram && bytesEqual(previous.sram, next.sram))
    ? [{ data: previous.sram, savedAt: previous.updatedAt }]
    : [];

/**
 * Conflicting legacy records MUST remain available for export instead of losing bytes or metadata.
 */
const readEmulatorSave = async (gameId: string): Promise<EmulatorSaveRecord | undefined> => {
  if (!/^[a-f0-9]{40}$/.test(gameId)) {
    return normalizeRecord(await readTransaction<unknown>((store) => store.get(gameId)));
  }
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    let result: EmulatorSaveRecord | undefined;
    const canonical = store.get(gameId);
    canonical.onsuccess = () => {
      result = normalizeRecord(canonical.result);
      const legacy = store.get(`${gameId}.chd`);
      legacy.onsuccess = () => {
        const previous = normalizeRecord(legacy.result);
        if (!previous) return;
        const existing = result;
        result = existing
          ? {
              ...existing,
              state: existing.state || previous.state,
              sram: existing.sram || previous.sram,
              slots: mergeSlots(existing, previous),
            }
          : { ...previous, gameId, gameName: gameId };
        store.put(copyRecord(result), gameId);
        if (existing) storeConflict(store, `${gameId}.chd`, previous);
        store.delete(`${gameId}.chd`);
      };
    };
    transaction.oncomplete = () => {
      database.close();
      resolve(result ? copyRecord(result) : undefined);
    };
    transaction.onabort = transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error("Could not migrate the emulator save identity."));
    };
  });
};

/** The SHA-1 IDs that have a save, without reading the saves. */
const listEmulatorSaveSha1s = async (): Promise<string[]> => {
  const keys = (await readTransaction<IDBValidKey[]>((store) => store.getAllKeys())) ?? [];
  const ids = keys.flatMap((key) => (typeof key === "string" && key.match(/^([a-f0-9]{40})(?:\.chd)?$/)?.[1]) || []);
  return [...new Set(ids)];
};

/**
 * Moves a disc's earlier save from its own ID to the shared ID. Returns the ID to use.
 * `ownIds` MUST be IDs that have a save. Nothing moves with several, or when `sharedId` already has a save.
 * The first own ID then stays in use, so no save replaces another.
 */
const adoptEmulatorSave = async (sharedId: string, ownIds: readonly string[]): Promise<string> => {
  const [ownId] = ownIds;
  if (!ownId) return sharedId;
  if (ownIds.length > 1) return ownId;
  // Also moves a `.chd` record to this ID.
  if (!(await readEmulatorSave(ownId))) return sharedId;
  let moved = false;
  let saveId = ownId;
  await runTransaction("readwrite", (store) => {
    const own = store.get(ownId);
    own.onsuccess = () => {
      const record = normalizeRecord(own.result);
      // Another load of this disc can move the save between the read above and this transaction.
      if (!record) {
        saveId = sharedId;
        return;
      }
      const shared = store.getKey(sharedId);
      shared.onsuccess = () => {
        if (shared.result !== undefined) return;
        store.put(copyRecord({ ...record, gameId: sharedId, gameName: sharedId }), sharedId);
        store.delete(ownId);
        moved = true;
        saveId = sharedId;
      };
    };
  });
  if (moved) notifySaveSync({ fromGameId: ownId, kind: "adopted", toGameId: sharedId });
  logger.debug(moved ? "moved an emulator save to its shared ID" : "did not move an emulator save", {
    ownId,
    saveId,
    sharedId,
  });
  return saveId;
};

/** The keys of the games that this page loaded, by save ID. A save stored for one of them gets its key. */
const gameKeys = new Map<string, string>();

/** The `gameKey` of a record that is about to be written, or nothing when the game is not known. */
const gameKeyField = (gameId: string, previous?: EmulatorSaveRecord): Pick<EmulatorSaveRecord, "gameKey"> => {
  const gameKey = gameKeys.get(gameId) ?? previous?.gameKey;
  return gameKey ? { gameKey } : {};
};

/** Records which game a ROM is a version of, also in a save that the ROM already has. */
const rememberEmulatorGameKey = async (gameId: string, gameKey: string): Promise<void> => {
  gameKeys.set(gameId, gameKey);
  await runTransaction("readwrite", (store) => {
    const request = store.get(gameId);
    request.onsuccess = () => {
      const record = normalizeRecord(request.result);
      if (record && record.gameKey !== gameKey) store.put(copyRecord({ ...record, gameKey }), gameId);
    };
  });
};

/** A game that never saved leaves blank memory, one repeated value. */
const isBlankSram = (sram: Uint8Array) => sram.every((value) => value === sram[0]);

const PSX_CARD_BYTES = 128 * 1024;
const PSX_CARD_FRAME_BYTES = 128;
const PSX_CARD_BLOCKS = 15;
const PSX_CARD_FIRST_BLOCK_USED = 0x51;
const PSX_CARD_FIRST_BLOCK_DELETED = 0xa1;

const isPsxCard = (sram: Uint8Array) => sram.byteLength === PSX_CARD_BYTES && sram[0] === 0x4d && sram[1] === 0x43;

/** The first block is a directory with one frame per block after it, and each frame starts with the block's state. */
const psxBlockStates = (sram: Uint8Array) =>
  Array.from({ length: PSX_CARD_BLOCKS }, (_, block) => sram[(block + 1) * PSX_CARD_FRAME_BYTES] ?? 0);

/** A GameCube card holds its directory twice, in its second and third 8 KiB blocks. */
const GAMECUBE_DIRECTORY_OFFSETS = [0x2000, 0x4000];
const GAMECUBE_DIRECTORY_ENTRY_BYTES = 127 * 0x40;
/** A directory block ends with its write count and two checksums, as big-endian 16-bit values. */
const GAMECUBE_WRITE_COUNT_OFFSET = 0x1ffa;
const GAMECUBE_CHECKSUM_OFFSET = 0x1ffc;

const hasGameCubeDirectoryChecksum = (directory: DataView): boolean => {
  let sum = 0;
  let inverseSum = 0;
  for (let offset = 0; offset < GAMECUBE_CHECKSUM_OFFSET; offset += 2) {
    const word = directory.getUint16(offset);
    sum = (sum + word) & 0xffff;
    inverseSum = (inverseSum + (word ^ 0xffff)) & 0xffff;
  }
  const stored = (value: number) => (value === 0xffff ? 0 : value);
  return (
    directory.getUint16(GAMECUBE_CHECKSUM_OFFSET) === stored(sum) &&
    directory.getUint16(GAMECUBE_CHECKSUM_OFFSET + 2) === stored(inverseSum)
  );
};

const isGameCubeCard = (sram: Uint8Array): boolean =>
  GAMECUBE_DIRECTORY_OFFSETS.every(
    (offset) =>
      sram.byteLength >= offset + 0x2000 &&
      hasGameCubeDirectoryChecksum(new DataView(sram.buffer, sram.byteOffset + offset, 0x2000)),
  );

/** How often the directory of a GameCube card without saves was written. `null` for any other bytes. */
const readEmptyGameCubeCardWrites = (sram: Uint8Array): number | null => {
  if (!isGameCubeCard(sram)) return null;
  let writes = -1;
  let entries: Uint8Array | undefined;
  for (const offset of GAMECUBE_DIRECTORY_OFFSETS) {
    // The directory written last is the current one.
    const count = new DataView(sram.buffer, sram.byteOffset + offset).getInt16(GAMECUBE_WRITE_COUNT_OFFSET);
    if (count <= writes) continue;
    writes = count;
    entries = sram.subarray(offset, offset + GAMECUBE_DIRECTORY_ENTRY_BYTES);
  }
  return entries?.every((value) => value === 0xff) ? writes : null;
};

/** SRAM that no game has saved to: blank memory, or a memory card that holds no save. */
const isEmptySram = (sram: Uint8Array): boolean => {
  if (isBlankSram(sram)) return true;
  if (isPsxCard(sram)) return !psxBlockStates(sram).includes(PSX_CARD_FIRST_BLOCK_USED);
  return readEmptyGameCubeCardWrites(sram) !== null;
};

/** A PlayStation memory card that holds no save but marks a deleted one, unlike a new card. */
const isErasedPsxCard = (sram: Uint8Array): boolean =>
  isPsxCard(sram) && isEmptySram(sram) && psxBlockStates(sram).includes(PSX_CARD_FIRST_BLOCK_DELETED);

/** Like [isErasedPsxCard], for any card kind that can be told apart from a new one. */
const isErasedSaveCard = (sram: Uint8Array): boolean =>
  isErasedPsxCard(sram) || (readEmptyGameCubeCardWrites(sram) ?? 0) > 0;

/** A formatted PlayStation or GameCube memory card that no game has saved to. */
const isNewSaveCard = (sram: Uint8Array): boolean =>
  (isPsxCard(sram) && isEmptySram(sram) && !isErasedPsxCard(sram)) || readEmptyGameCubeCardWrites(sram) === 0;

type EmulatorSaveSource = Pick<EmulatorSaveRecord, "gameId" | "label" | "updatedAt">;

/**
 * The in-game saves of other versions of a game, newest first. None when the game has a save of its own.
 * `sourceId` is the ID of the ROM that a patched ROM was made from, which counts as a version without a key.
 */
const findSavesOfOtherVersions = async (game: {
  gameId: string;
  gameKey?: string;
  sourceId?: string;
}): Promise<EmulatorSaveSource[]> => {
  const { gameId, gameKey, sourceId } = game;
  if (!(saveStorageEnabled && (gameKey || sourceId))) return [];
  if (!(await listEmulatorSaveSha1s()).some((id) => id !== gameId)) return [];
  const own = await readEmulatorSave(gameId);
  if (own?.sram && !isEmptySram(own.sram)) return [];
  const isVersionOfGame = (record: { gameId: string; gameKey?: string }) =>
    record.gameId === sourceId || (gameKey !== undefined && record.gameKey === gameKey);
  return (await listEmulatorSaves())
    .filter((record) => record.gameId !== gameId && /^[a-f0-9]{40}$/.test(record.gameId) && isVersionOfGame(record))
    .filter((record) => record.sram && !isEmptySram(record.sram))
    .map((record) => ({ gameId: record.gameId, label: record.label, updatedAt: record.updatedAt }));
};

/** What [undoEmulatorSaveCopy] needs to put back the save that a copy took the place of. */
type EmulatorSaveCopy = {
  gameId: string;
  sram: Uint8Array;
  previous?: EmulatorSaveRecord;
};

type KeptPlaces = Pick<EmulatorSaveRecord, "earlier" | "stop">;

const outdatedPlaces = ({ stop, earlier }: KeptPlaces): KeptPlaces => ({
  ...(stop ? { stop: { ...stop, outdated: true } } : {}),
  ...(earlier ? { earlier: { ...earlier, outdated: true } } : {}),
});

/** A place stored before the in-game save changed holds older save memory. */
const placesAfterSaveChange = (previous: EmulatorSaveRecord | undefined, sram: Uint8Array | undefined): KeptPlaces => {
  if (!previous) return {};
  const { stop, earlier } = previous;
  return !sram || isSameSram(sram, previous.sram) ? { earlier, stop } : outdatedPlaces(previous);
};

/**
 * Copies the in-game save of one ROM to another. The source stays as it is. Its save state is not copied. A state holds
 * the memory of the exact ROM that made it. A save that the target already has joins its list of recent saves. Both
 * happen in the same transaction.
 */
const copyEmulatorSaveSram = async (copy: { from: string; label: string; to: string }): Promise<EmulatorSaveCopy> => {
  const { from, label, to } = copy;
  // An offer made before save storage was turned off MUST NOT overwrite anything.
  if (!saveStorageEnabled) throw new Error("Save storage is off, so the stored save was not changed.");
  let outcome: EmulatorSaveCopy | undefined;
  await runStateTransaction((stores) => {
    const source = stores.games.get(from);
    source.onsuccess = () => {
      const sram = normalizeRecord(source.result)?.sram;
      if (!sram) return;
      const target = stores.games.get(to);
      target.onsuccess = () => {
        const previous = normalizeRecord(target.result);
        const updatedAt = Date.now();
        const next = { ...previous, gameId: to, gameName: to, label, sram, ...gameKeyField(to, previous), updatedAt };
        Object.assign(next, placesAfterSaveChange(previous, sram));
        putRecordListing(stores, next, {
          additions: [...replacedSave(previous, next), { copied: true, data: sram, move: true, savedAt: updatedAt }],
        });
        outcome = { gameId: to, previous, sram };
      };
    };
  });
  if (!outcome) throw new Error("The save to copy no longer exists.");
  undoneCopies.delete(to);
  clearEmulatorSavePreview(to);
  announceSaves(to);
  notifySaveSync({ data: new Uint8Array(outcome.sram), gameId: to, kind: "sram" });
  logger.debug("copied SRAM from another version of the game", { from, to });
  return outcome;
};

/**
 * Puts back the in-game save from before a copy, or none when there was none. Only the in-game save changes, so
 * everything stored since the copy stays. The save that the copy left in use joins the list. The caller MUST restart
 * the game, because its player still holds the copy.
 */
const undoEmulatorSaveCopy = async ({ gameId, previous }: EmulatorSaveCopy): Promise<void> => {
  let restoredSram: Uint8Array | undefined;
  await runStateTransaction((stores) => {
    const request = stores.games.get(gameId);
    request.onsuccess = () => {
      const current = normalizeRecord(request.result);
      if (!current) return;
      const { sram: replaced, ...rest } = current;
      const next: EmulatorSaveRecord = previous?.sram
        ? { ...rest, label: previous.label, sram: previous.sram, updatedAt: previous.updatedAt }
        : rest;
      restoredSram = next.sram;
      const isSamePlace = !!current.stop && current.stop.key === previous?.stop?.key;
      const places = placesAfterSaveChange(current, next.sram);
      Object.assign(next, places, isSamePlace ? { stop: previous?.stop } : {});
      const additions = replacedSave(current, next);
      // `next` still has the recent list. A copied save that joins it now also keeps the record.
      const joinsList = additions.some(({ data }) => !isEmptySram(data));
      if (hasAnySave(next) || joinsList) {
        putRecordListing(stores, next, { additions });
      } else stores.games.delete(gameId);
      logger.debug("undid an SRAM copy", { gameId, hadSram: !!replaced, restored: !!next.sram });
    };
  });
  undoneCopies.add(gameId);
  clearEmulatorSavePreview(gameId);
  announceSaves(gameId);
  // Before the restored blank card, which a sync that counts it sends after this.
  if (!restoredSram || isEmptySram(new Uint8Array(restoredSram))) notifySaveSync({ gameId, kind: "sram-removed" });
  if (restoredSram) notifySaveSync({ data: new Uint8Array(restoredSram), gameId, kind: "sram" });
};

type UpdatePartResult = { record: EmulatorSaveRecord; written: boolean };

/** What a write of one part leaves as it was. */
const keptParts = (previous: EmulatorSaveRecord | undefined): Partial<EmulatorSaveRecord> => ({
  ...(previous?.state ? { state: previous.state } : {}),
  ...(previous?.sram ? { sram: previous.sram } : {}),
  ...(previous?.recent ? { recent: previous.recent } : {}),
  ...(previous?.stop ? { stop: previous.stop } : {}),
  ...(previous?.earlier ? { earlier: previous.earlier } : {}),
});

const notifyCommittedPart = ({
  kind,
  suppressSync,
  update,
  written,
}: {
  kind: EmulatorSavePart;
  suppressSync: boolean;
  update: EmulatorSaveUpdate;
  written: boolean;
}) => {
  if (!written || suppressSync) return;
  if (kind !== "sram") {
    notifySaveSync({ gameId: update.gameId, kind: "state", slot: 1 });
    return;
  }
  const data = copyBytes(update.data);
  if (data) notifySaveSync({ data, gameId: update.gameId, kind: "sram" });
};

/** Whether a stored part wins over dropped data. A new memory card holds no save, so data with one replaces it. */
const keepsStoredPart = (stored: Uint8Array | undefined, data: Uint8Array): boolean =>
  !!stored && !(isNewSaveCard(stored) && !isEmptySram(data));

const putPartRecord = (
  stores: Parameters<typeof putRecordListing>[0],
  {
    previous,
    next,
    markStopOutdated,
  }: { previous?: EmulatorSaveRecord; next: EmulatorSaveRecord; markStopOutdated: boolean },
) => {
  if (markStopOutdated) Object.assign(next, placesAfterSaveChange(previous, next.sram));
  putRecordListing(stores, next, { additions: replacedSave(previous, next) });
};

/** `keepExisting` leaves a part that is already stored alone, decided inside the writing transaction. */
const updatePartResult = async (
  kind: EmulatorSavePart,
  update: EmulatorSaveUpdate,
  {
    keepExisting = false,
    preserveMetadata = false,
    suppressSync = false,
    markStopOutdated = false,
  }: { keepExisting?: boolean; preserveMetadata?: boolean; suppressSync?: boolean; markStopOutdated?: boolean } = {},
): Promise<UpdatePartResult> => {
  await readEmulatorSave(update.gameId);
  let replacedKeys: string[] = [];
  let next: EmulatorSaveRecord | undefined;
  let written = false;
  let failure: Error | undefined;
  await runStateTransaction((stores, transaction) => {
    const request = stores.games.get(update.gameId);
    request.onsuccess = () => {
      try {
        const previous = normalizeRecord(request.result);
        if (keepExisting && keepsStoredPart(previous?.[kind], update.data)) {
          next = previous;
          return;
        }
        written = true;
        const stateSlots = slotsAfterWrite(previous, kind);
        replacedKeys = stateSlots.replacedKeys;
        const { gameName, label } = preserveMetadata && previous ? previous : update;
        next = {
          gameId: update.gameId,
          gameName,
          label,
          ...keptParts(previous),
          ...stateSlots.field,
          [kind]: copyBytes(update.data),
          ...gameKeyField(update.gameId, previous),
          updatedAt: Date.now(),
        };
        putPartRecord(stores, { previous, next, markStopOutdated });
      } catch (error) {
        failure = error instanceof Error ? error : new Error(String(error));
        transaction.abort();
      }
    };
  }).catch((error) => {
    throw failure || error;
  });
  if (!next) throw new Error("Emulator save transaction completed without a record.");
  await releaseStateBlobs(update.gameId, replacedKeys).catch(warnStateCleanup);
  // The listing changed the list after `next` was built.
  const record = (await readEmulatorSave(update.gameId)) ?? next;
  if (written && kind === "sram") announceSaves(update.gameId);
  notifyCommittedPart({ kind, suppressSync, update, written });
  return { record: copyRecord(record), written };
};

const warnStateCleanup = (error: unknown) =>
  logger.warn("could not delete a replaced save state", {
    message: error instanceof Error ? error.message : String(error),
  });

const updatePart = async (
  kind: EmulatorSavePart,
  update: EmulatorSaveUpdate,
  options?: { preserveMetadata?: boolean; suppressSync?: boolean; markStopOutdated?: boolean },
): Promise<EmulatorSaveRecord> => (await updatePartResult(kind, update, options)).record;

const listEmulatorSaves = async (): Promise<EmulatorSaveRecord[]> => {
  let result = await readTransaction<unknown[]>((store) => store.getAll());
  for (const raw of result || []) {
    const record = normalizeRecord(raw);
    if (record && /^[a-f0-9]{40}\.chd$/.test(record.gameId)) {
      await readEmulatorSave(record.gameId.slice(0, -4));
    }
  }
  result = await readTransaction<unknown[]>((store) => store.getAll());
  return (result || [])
    .map((raw) => {
      return normalizeRecord(raw);
    })
    .filter((record): record is EmulatorSaveRecord => !!record)
    .map(copyRecord)
    .sort((left, right) => right.updatedAt - left.updatedAt || left.gameId.localeCompare(right.gameId));
};

/** A place that no record names yet. Else it would bring a deleted game back. */
const deleteLeftPlace = async (gameId: string): Promise<void> => {
  if (readLeftPlaceCopy(gameId)) removeLeftCopy();
  const key = leftPlaceKey(gameId);
  const place = await readTransaction<LeftPlace>((store) => store.get(key), STATE_STORE_NAME);
  if (!place) return;
  await runTransaction(
    "readwrite",
    (store) => {
      store.delete(place.stop.key);
      store.delete(key);
    },
    STATE_STORE_NAME,
  );
  unadoptedPlaces.delete(gameId);
};

const deleteEmulatorSave = async (gameId: string): Promise<void> => {
  const previous = await readEmulatorSave(gameId);
  await deleteLeftPlace(gameId).catch(warnStateCleanup);
  await runTransaction("readwrite", (store) => store.delete(gameId));
  if (slotKeys(previous).length || recentKeys(previous).length) {
    await runStateTransaction(({ games, states, saves }) => {
      deleteUnreferenced({ blobs: states, games }, { gameId, keys: slotKeys(previous) });
      deleteUnreferenced({ blobs: saves, games }, { gameId, keys: recentKeys(previous), keysOf: recentKeys });
    }).catch(warnStateCleanup);
  }
  if (previous) {
    await deleteBuiltinRecords(previous).catch((error) => {
      logger.warn("EmulatorJS built-in save cleanup failed", {
        message: error instanceof Error ? error.message : String(error),
      });
    });
  }
};

/** Packs and stores slot 1. It takes `update.data`, so the caller MUST NOT use that afterwards. */
const saveEmulatorState = async (update: EmulatorSaveUpdate, options?: { suppressSync?: boolean }) =>
  updatePart("state", { ...update, data: await packState(update.data) }, options);

/** Stores one slot with its time and thumbnail; slot 1 is the record's `state`. */
const storeOwnedStateSlot = async (
  update: EmulatorSaveUpdate & { slot: number; thumbnail?: Uint8Array; savedAt?: number },
  options: { suppressSync?: boolean } = {},
): Promise<void> => {
  const { gameId, slot } = update;
  if (!isStateSlot(slot)) throw new Error("The save-state slot is not supported.");
  // Before the transaction, which would end while this waits.
  const data = await packState(update.data);
  const thumbnail = copyBytes(update.thumbnail);
  await readEmulatorSave(gameId);
  await runStateTransaction(({ games, states }) => {
    const request = games.get(gameId);
    request.onsuccess = () => {
      const previous = normalizeRecord(request.result);
      // Slot 1's bytes are the record's own, so its entry in the state store holds only a thumbnail.
      const blob = { ...(slot > 1 ? { data } : {}), ...(thumbnail ? { thumbnail } : {}) };
      const key = slot > 1 || thumbnail ? createStateKey(gameId, slot) : undefined;
      if (key) putStateBlob(states, key, blob);
      games.put(copyRecord(recordWithStateSlot(previous, update, data, key)), gameId);
      deleteUnreferenced({ blobs: states, games }, { gameId, keys: slotKey(previous, slot) });
    };
  });
  if (!options.suppressSync) notifySaveSync({ gameId, kind: "state", slot });
};

/** Like [storeOwnedStateSlot], but the caller keeps its bytes. */
const saveEmulatorStateSlot = (
  update: Parameters<typeof storeOwnedStateSlot>[0],
  options?: { suppressSync?: boolean },
): Promise<void> => storeOwnedStateSlot({ ...update, data: new Uint8Array(update.data) }, options);

const readStateBlob = async (key: string | undefined): Promise<StoredStateBlob | undefined> =>
  key ? readTransaction<StoredStateBlob>((store) => store.get(key), STATE_STORE_NAME) : undefined;

const readSlotThumbnail = async (
  gameId: string,
  { slot, key }: EmulatorStateSlotMeta,
): Promise<Uint8Array | undefined> => {
  if (!key) return undefined;
  // Slot 1's blob holds no state bytes.
  if (slot === 1) return copyBytes((await readStateBlob(key))?.thumbnail);
  const copy = await readStateBlob(thumbnailKey(key));
  if (copy) return copyBytes(copy.thumbnail);
  // A state stored without a thumbnail copy is read whole this once, to make the copy.
  const thumbnail = copyBytes((await readStateBlob(key))?.thumbnail);
  await runStateTransaction(({ games, states }) => {
    const request = games.get(gameId);
    request.onsuccess = () => {
      // The slot can have been written or deleted since it was read.
      if (!slotKey(normalizeRecord(request.result), slot).includes(key)) return;
      states.put(thumbnail ? { thumbnail } : {}, thumbnailKey(key));
    };
  }).catch((error) => {
    logger.warn("Save-state thumbnail copy failed", {
      message: error instanceof Error ? error.message : String(error),
    });
  });
  return thumbnail;
};

/** One row of the slot list. Slot 1 has no entry when nothing but the record's `state` is stored for it. */
const readListedSlot = async (
  gameId: string,
  { meta, size, slot }: { meta: EmulatorStateSlotMeta | undefined; size: number; slot: number },
): Promise<EmulatorStateSlot> => {
  const thumbnail = meta ? await readSlotThumbnail(gameId, meta) : undefined;
  return {
    slot,
    size,
    ...(meta?.savedAt ? { savedAt: meta.savedAt } : {}),
    ...(thumbnail ? { thumbnail } : {}),
  };
};

/** The occupied slots of a game, in slot order. */
const listEmulatorStateSlots = async (gameId: string): Promise<EmulatorStateSlot[]> => {
  const record = await readEmulatorSave(gameId);
  if (!record) return [];
  const slots: EmulatorStateSlot[] = [];
  for (let slot = 1; slot <= EMULATOR_STATE_SLOTS; slot += 1) {
    const meta = record.slots?.find((entry) => entry.slot === slot);
    if (slot === 1 ? !record.state : !meta) continue;
    const size = slot === 1 ? record.state?.byteLength : meta?.size;
    slots.push(await readListedSlot(gameId, { meta, size: size ?? 0, slot }));
  }
  return slots;
};

/** One slot's bytes as they are stored, which can be packed. */
const readStoredStateSlot = async (gameId: string, slot: number): Promise<Uint8Array | undefined> => {
  const record = await readEmulatorSave(gameId);
  if (slot === 1) return record?.state;
  return copyBytes((await readStateBlob(record?.slots?.find((meta) => meta.slot === slot)?.key))?.data);
};

/** One slot's state as the core gave it. */
const readEmulatorStateSlot = async (gameId: string, slot: number): Promise<Uint8Array | undefined> => {
  const data = await readStoredStateSlot(gameId, slot);
  return data && unpackState(data);
};

const hasEmulatorStateSlot = (record: EmulatorSaveRecord, slot: number): boolean =>
  slot === 1 ? Boolean(record.state) : Boolean(record.slots?.some((meta) => meta.slot === slot));

const removeEmulatorStateSlot = (record: EmulatorSaveRecord, slot: number): EmulatorSaveRecord => {
  const next = { ...record, slots: withSlot(record.slots ?? [], slot) };
  if (slot === 1) delete next.state;
  return next;
};

/** Removes one slot; a game left with no save at all leaves the list. */
const deleteEmulatorStateSlot = async (gameId: string, slot: number): Promise<void> => {
  await readEmulatorSave(gameId);
  let deleted = false;
  await runStateTransaction(({ games, states }) => {
    const request = games.get(gameId);
    request.onsuccess = () => {
      const previous = normalizeRecord(request.result);
      if (!previous) return;
      if (!hasEmulatorStateSlot(previous, slot)) return;
      deleted = true;
      const removed = previous.slots?.find((meta) => meta.slot === slot)?.key;
      const next = removeEmulatorStateSlot(previous, slot);
      if (hasAnySave(next)) {
        games.put(copyRecord(next), gameId);
      } else games.delete(gameId);
      deleteUnreferenced({ blobs: states, games }, { gameId, keys: removed ? [removed] : [] });
    };
  });
  if (deleted) notifySaveSync({ gameId, kind: "state-deleted", slot });
};

/** Adds the state bytes an export file needs; a conflict needs the time even for slot 1 alone. */
const loadEmulatorSaveSlots = async (record: EmulatorSaveRecord): Promise<EmulatorSaveRecord> => {
  if (!record.slots?.length) return record;
  if (!(isConflictingCopy(record.gameId) || record.slots.some((meta) => meta.slot > 1))) return record;
  const slotData: EmulatorStateSlotData[] = [];
  for (const meta of record.slots) {
    const blob = await readStateBlob(meta.key);
    const state = copyBytes(blob?.data);
    const thumbnail = copyBytes(blob?.thumbnail);
    if (meta.slot > 1 && !state) throw new Error(`The save state in slot ${meta.slot} could not be read.`);
    slotData.push({
      slot: meta.slot,
      savedAt: meta.savedAt,
      ...(state ? { state } : {}),
      ...(thumbnail ? { thumbnail } : {}),
    });
  }
  return { ...record, slotData };
};
const saveEmulatorSram = (update: EmulatorSaveUpdate) => updatePart("sram", update);

/** Stores a save that sync pulled. A place stored before it holds older save memory, so it is marked outdated. */
const saveSyncedEmulatorSram = async (update: EmulatorSaveUpdate): Promise<void> => {
  await saveEmulatorSram(update);
  await markEmulatorStopStateOutdated(update.gameId);
};

declare const __EMULATORJS_BUILD__: string | undefined;
/** Unset in a test, whose places then count as made by this build. */
const emulatorBuild = () => (typeof __EMULATORJS_BUILD__ === "string" ? __EMULATORJS_BUILD__ : undefined);

/** The stored place that each running game went on from, by the ID of its record. */
const continuedPlaces = new Map<string, string>();

/** The game goes on from this stored place, so its next place takes over from it. */
const continueEmulatorPlace = (gameId: string, key: string) => {
  continuedPlaces.set(gameId, key);
};

/** The game went somewhere else, such as its start. Its next place then leaves the stored one readable. */
const releaseEmulatorPlace = (gameId: string) => {
  continuedPlaces.delete(gameId);
};

const isEmulatorPlaceContinued = (gameId: string) => continuedPlaces.has(gameId);

/** Makes `stop` the record's place. A place that the game did not go on from stays as the earlier one. */
const putStopPlace = (
  { games, states }: Pick<SaveStores, "games" | "states">,
  previous: EmulatorSaveRecord | undefined,
  { gameId, gameName, label, stop }: Omit<EmulatorSaveUpdate, "data"> & { stop: EmulatorStopStateMeta },
) => {
  const replaced = previous?.stop;
  const isKept = !!replaced && replaced.key !== continuedPlaces.get(gameId);
  const earlier = isKept ? replaced : previous?.earlier;
  // The in-game save's age comes from `updatedAt`. Only a Stop, which stores that save too, renews it.
  const updatedAt = (stop.auto && previous?.updatedAt) || stop.savedAt;
  games.put(copyRecord({ ...previous, earlier, gameId, gameName, label, stop, updatedAt }), gameId);
  const unused = isKept ? previous?.earlier : replaced;
  deleteUnreferenced({ blobs: states, games }, { gameId, keys: unused ? [unused.key] : [] });
  continuedPlaces.set(gameId, stop.key);
};

/** Whether a player holds save memory older than the stored one, so its place is an older one too. */
const holdsOlderSave = (session: EmulatorSaveSession | undefined) => !!(session?.keepsApart || session?.conflictId);

/** Stores the state that Stop took, in place of the one before it. */
const saveEmulatorStopState = async (update: EmulatorSaveUpdate & { thumbnail?: Uint8Array }): Promise<void> => {
  const { gameId, gameName, label } = update;
  const data = copyBytes(update.data);
  if (!data) throw new Error("The save state has no data.");
  const thumbnail = copyBytes(update.thumbnail);
  await readEmulatorSave(gameId);
  const session = players.get(gameId);
  const held = session?.stored;
  await runStateTransaction((stores) => {
    const request = stores.games.get(gameId);
    request.onsuccess = () => {
      const previous = normalizeRecord(request.result);
      const savedAt = Date.now();
      const key = createStateKey(gameId, "stop");
      stores.states.put({ data, ...(thumbnail ? { thumbnail } : {}) }, key);
      // A player that holds an older save memory than the stored one makes an older place too.
      const isOutdated =
        holdsOlderSave(session) || (!!held && !!previous?.sram && !isSameSram(previous.sram, held.sram));
      const build = emulatorBuild();
      const stop: EmulatorStopStateMeta = {
        key,
        savedAt,
        size: data.byteLength,
        ...(isOutdated ? { outdated: true } : {}),
        ...(build ? { build } : {}),
      };
      putStopPlace(stores, previous, { gameId, gameName, label, stop });
    };
  });
  announceEmulatorStates(gameId);
};

/**
 * A place on its way into the game's record. A page that closes gets no answer from IndexedDB, so it can only write
 * and not first read the record. The next read of the place moves it there.
 */
type LeftPlace = Omit<EmulatorSaveUpdate, "data"> & {
  stop: EmulatorStopStateMeta;
  /** The in-game saves that this place is as new as: the one its player read or wrote last, and the one in the game. */
  saves: Uint8Array[];
};

const leftPlaceKey = (gameId: string) => `${gameId}/left`;

/** The left places of this page that no record names yet. */
const unadoptedPlaces = new Map<string, EmulatorStopStateMeta>();

/** Hands the writes to the browser before it returns, which then finishes them even for a page that closes. */
const writeLeftPlace = (database: IDBDatabase, place: LeftPlace, blob: StoredStateBlob): Promise<void> => {
  const { gameId, stop } = place;
  const unadopted = unadoptedPlaces.get(gameId);
  // The newer place was written while this one waited for its picture.
  if (unadopted && unadopted.savedAt > stop.savedAt) return Promise.resolve();
  const transaction = database.transaction(STATE_STORE_NAME, "readwrite");
  const states = transaction.objectStore(STATE_STORE_NAME);
  if (unadopted) states.delete(unadopted.key);
  states.put(blob, stop.key);
  states.put(place, leftPlaceKey(gameId));
  // Without this, the browser drops the writes of a page that closes before it hears that they ended.
  transaction.commit?.();
  unadoptedPlaces.set(gameId, stop);
  return new Promise((resolve, reject) => {
    const fail = () => reject(transaction.error || new Error("The place could not be stored."));
    transaction.onabort = fail;
    transaction.onerror = fail;
    transaction.oncomplete = () => resolve();
  });
};

const isOlderThanSave = ({ saves, stop }: LeftPlace, stored: Uint8Array | undefined) =>
  stop.outdated === true || (!!stored && !saves.some((save) => isSameSram(save, stored)));

/** What a leaving page wrote outside IndexedDB, when it is a place of this game. */
const readLeftPlaceCopy = (gameId: string) => {
  const copy = readLeftCopy<{ blob: StoredStateBlob; place: LeftPlace }>();
  return copy?.place?.gameId === gameId && copy.blob?.data instanceof Uint8Array && normalizeStop(copy.place.stop)
    ? copy
    : undefined;
};

/** Brings back a place that IndexedDB never got, because the browser dropped the closing page's write. */
const restoreLeftPlace = async (gameId: string): Promise<void> => {
  const copy = readLeftPlaceCopy(gameId);
  if (!copy) return;
  const { blob, place } = copy;
  const left = await readTransaction<LeftPlace>((store) => store.get(leftPlaceKey(gameId)), STATE_STORE_NAME);
  const known = [left?.stop, (await readEmulatorSave(gameId))?.stop];
  if (!known.some((stop) => stop && stop.savedAt >= place.stop.savedAt)) await writeLeftPlaceLater(place, blob);
  removeLeftCopy();
};

/** Moves a place that a leaving page wrote into the game's record. */
const adoptLeftPlace = async (gameId: string): Promise<void> => {
  await restoreLeftPlace(gameId);
  const key = leftPlaceKey(gameId);
  // Most reads find none, and those need no write.
  if (!(await readTransaction<LeftPlace>((store) => store.get(key), STATE_STORE_NAME))) return;
  await readEmulatorSave(gameId);
  await runStateTransaction((stores) => {
    const read = stores.states.get(key);
    read.onsuccess = () => {
      const place = read.result as LeftPlace | undefined;
      const stop = normalizeStop(place?.stop);
      stores.states.delete(key);
      if (!(place && stop)) return;
      const request = stores.games.get(gameId);
      request.onsuccess = () => {
        const previous = normalizeRecord(request.result);
        // A Stop can have stored a newer place meanwhile.
        if (previous?.stop && previous.stop.savedAt > stop.savedAt) {
          stores.states.delete(stop.key);
          return;
        }
        if (isOlderThanSave(place, previous?.sram)) stop.outdated = true;
        putStopPlace(stores, previous, { gameId, gameName: place.gameName, label: place.label, stop });
      };
    };
  });
  unadoptedPlaces.delete(gameId);
};

/** An open connection, because opening one takes an answer that a closing page does not get. */
let leaveDatabase: IDBDatabase | undefined;

/** Opens the database connection ahead of a leaving write. */
const prepareEmulatorPlaces = async (): Promise<void> => {
  if (leaveDatabase || !saveStorageEnabled) return;
  const database = await openDatabase();
  if (leaveDatabase) {
    database.close();
    return;
  }
  const forget = () => {
    if (leaveDatabase === database) leaveDatabase = undefined;
  };
  // It MUST NOT hold up a newer app version in another tab, or the deletion of the site's data.
  database.onversionchange = () => {
    forget();
    database.close();
  };
  database.onclose = forget;
  leaveDatabase = database;
};

const writeLeftPlaceNow = (place: LeftPlace, blob: StoredStateBlob): Promise<void> | undefined => {
  const database = leaveDatabase;
  if (!database) return undefined;
  try {
    return writeLeftPlace(database, place, blob);
  } catch (error) {
    // WebKit can lose the connection without saying so.
    leaveDatabase = undefined;
    logger.debug("the open connection is gone", { message: String(error) });
    return undefined;
  }
};

const writeLeftPlaceLater = async (place: LeftPlace, blob: StoredStateBlob): Promise<void> => {
  const database = await openDatabase();
  try {
    await writeLeftPlace(database, place, blob);
  } finally {
    database.close();
  }
};

type KeptPlace = EmulatorSaveUpdate & {
  /** The player that runs the game. `gameId` is the record that holds its place. */
  saveId: string;
  /** The place waits for this. Without it, the place is written before this function first waits. */
  picture?: Promise<Uint8Array | undefined>;
  thumbnail?: Uint8Array;
  /** The page can be closing. */
  isLeaving?: boolean;
};

/** Keeps the running game's place without a Stop, also for a page that is closing. */
const keepEmulatorPlace = async (kept: KeptPlace): Promise<void> => {
  const { data, gameId, gameName, label, picture, saveId } = kept;
  if (!saveStorageEnabled) return;
  const session = players.get(saveId);
  const held = session?.stored?.sram;
  // A game that runs on can change its save at each auto save, which would push every older save off the recent list.
  const flush = session && startSaveFlush(session, { lists: kept.isLeaving ?? false });
  const build = emulatorBuild();
  const stop: EmulatorStopStateMeta = {
    auto: true,
    key: createStateKey(gameId, "stop"),
    savedAt: Date.now(),
    size: data.byteLength,
    ...(holdsOlderSave(session) ? { outdated: true } : {}),
    ...(build ? { build } : {}),
  };
  const saves = [held, copyBytes(flush?.message.data)].filter((save) => save !== undefined);
  const place: LeftPlace = { gameId, gameName, label, saves, stop };
  const thumbnail = picture ? await picture : kept.thumbnail;
  const blob = { data, ...(thumbnail ? { thumbnail } : {}) };
  if (kept.isLeaving) writeLeftCopy({ blob, place });
  const written = writeLeftPlaceNow(place, blob) ?? writeLeftPlaceLater(place, blob);
  await Promise.all([
    written,
    // The place stays when only this fails. The player reports its own writes.
    flush?.write.catch((error: unknown) => logger.warn("could not store the in-game save", { message: String(error) })),
  ]);
  await adoptLeftPlace(gameId);
  logStep("emulator", "kept the place in the game", { size: data.byteLength });
};

/**
 * A Resume of a marked place keeps its save apart. A place stored after `storedUntil` stays as it is.
 */
const markEmulatorStopStateOutdated = async (gameId: string, storedUntil = Number.POSITIVE_INFINITY): Promise<void> => {
  await readEmulatorSave(gameId);
  await runStateTransaction(({ games }) => {
    const request = games.get(gameId);
    request.onsuccess = () => {
      const previous = normalizeRecord(request.result);
      if (!previous?.stop || previous.stop.savedAt > storedUntil) return;
      games.put(copyRecord({ ...previous, ...outdatedPlaces(previous) }), gameId);
    };
  });
};

const readPlace = async (meta: EmulatorStopStateMeta | undefined): Promise<EmulatorStopState | undefined> => {
  const blob = await readStateBlob(meta?.key);
  const data = copyBytes(blob?.data);
  if (!(meta && data)) return undefined;
  const thumbnail = copyBytes(blob?.thumbnail);
  const { key, savedAt, auto: isAuto = false, outdated: isOutdated = false, build } = meta;
  const isOtherBuild = build !== undefined && build !== emulatorBuild();
  return { data, isAuto, isOtherBuild, isOutdated, key, savedAt, ...(thumbnail ? { thumbnail } : {}) };
};

const readEmulatorStopState = async (gameId: string): Promise<EmulatorStopState | undefined> => {
  await adoptLeftPlace(gameId).catch((error: unknown) =>
    logger.warn("could not take up the place from the last visit", { message: String(error) }),
  );
  return readPlace((await readEmulatorSave(gameId))?.stop);
};

/** The place from before the game was last started over. */
const readEmulatorEarlierPlace = async (gameId: string): Promise<EmulatorStopState | undefined> =>
  readPlace((await readEmulatorSave(gameId))?.earlier);

/** One slot with its bytes, which can be packed. A save over it, or its deletion, can then be undone. */
const readEmulatorStateSlotData = async (gameId: string, slot: number): Promise<StoredState | undefined> => {
  const data = await readStoredStateSlot(gameId, slot);
  if (!data) return undefined;
  const meta = (await readEmulatorSave(gameId))?.slots?.find((entry) => entry.slot === slot);
  const thumbnail = copyBytes((await readStateBlob(meta?.key))?.thumbnail);
  return { data, savedAt: meta?.savedAt ?? 0, ...(thumbnail ? { thumbnail } : {}) };
};

const readRecentBytes = async (key: string): Promise<Uint8Array | undefined> =>
  copyBytes((await readTransaction<{ data?: Uint8Array }>((store) => store.get(key), RECENT_STORE_NAME))?.data);

/** A game's recent in-game saves, newest first. */
const listEmulatorRecentSaves = async (gameId: string): Promise<EmulatorRecentSave[]> => {
  const record = await readEmulatorSave(gameId);
  const list: EmulatorRecentSave[] = [];
  let found = false;
  for (const meta of record?.recent ?? []) {
    const data = await readRecentBytes(meta.key);
    if (!data) continue;
    const inUse: boolean = !found && !!record?.sram && bytesEqual(data, record.sram);
    found ||= inUse;
    list.push({ ...meta, data, inUse });
  }
  return list;
};

/** When the newest save on a game's list was stored. Reads none of the listed saves. */
const readEmulatorRecentSaveTime = async (gameId: string): Promise<number | undefined> =>
  (await readEmulatorSave(gameId))?.recent?.[0]?.savedAt;

/**
 * Removes one recent save from the list. The save in use stays in the record. A record left with no save at all is
 * removed and returned. An undo can then put it back.
 */
const deleteEmulatorRecentSave = async (gameId: string, key: string): Promise<EmulatorSaveRecord | undefined> => {
  let emptied: EmulatorSaveRecord | undefined;
  await runStateTransaction(({ games, saves }) => {
    const request = games.get(gameId);
    request.onsuccess = () => {
      const previous = normalizeRecord(request.result);
      if (!previous) return;
      const next = { ...previous, recent: previous.recent?.filter((meta) => meta.key !== key) ?? [] };
      if (hasAnySave(next)) games.put(copyRecord(next), gameId);
      else {
        emptied = next;
        games.delete(gameId);
      }
      deleteUnreferenced({ blobs: saves, games }, { gameId, keys: [key], keysOf: recentKeys });
    };
  });
  announceSaves(gameId);
  return emptied;
};

/** Lists a save again, with its own time. Used to undo a deletion, and for a save that stayed unchanged in a game. */
const addEmulatorRecentSave = async (
  gameId: string,
  addition: RecentAddition,
  { onlyInUse = false, emptied }: { onlyInUse?: boolean; emptied?: EmulatorSaveRecord } = {},
): Promise<void> => {
  let changed = false;
  await runStateTransaction((stores) => {
    const request = stores.games.get(gameId);
    request.onsuccess = () => {
      const record = normalizeRecord(request.result) ?? emptied;
      if (!record || (onlyInUse && !(record.sram && bytesEqual(record.sram, addition.data)))) return;
      changed = true;
      putRecordListing(stores, record, { additions: [addition] });
    };
  });
  if (changed) announceSaves(gameId);
};

const replaceEmulatorSaveSram = async (
  gameId: string,
  data: Uint8Array,
  expected?: Uint8Array,
): Promise<EmulatorSaveRecord> => {
  await readEmulatorSave(gameId);
  let next: EmulatorSaveRecord | undefined;
  let failure: Error | undefined;
  await runStateTransaction((stores, transaction) => {
    const request = stores.games.get(gameId);
    request.onsuccess = () => {
      const previous = normalizeRecord(request.result);
      if (!previous) failure = new Error("The selected emulator save no longer exists.");
      else if (expected && !(previous.sram && bytesEqual(previous.sram, expected))) {
        failure = new Error("The stored SRAM changed. Open it again before you replace it.");
      }
      if (failure || !previous) {
        transaction.abort();
        return;
      }
      next = { ...previous, ...placesAfterSaveChange(previous, data), sram: copyBytes(data), updatedAt: Date.now() };
      putRecordListing(stores, next, { additions: replacedSave(previous, next) });
    };
  }).catch((error) => {
    throw failure || error;
  });
  if (!next) throw new Error("The emulator SRAM replacement did not create a record.");
  announceSaves(gameId);
  notifySaveSync({ data: new Uint8Array(data), gameId, kind: "sram" });
  return copyRecord(next);
};

const base64ToBytes = (value: unknown, label: string): Uint8Array => {
  if (typeof value !== "string" || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new Error(`Invalid ${label} data in the EmulatorJS save file.`);
  }
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch (error) {
    throw new Error(`Invalid ${label} data in the EmulatorJS save file.`, { cause: error });
  }
};

const serializeEmulatorSave = (record: EmulatorSaveRecord): string => {
  const value: SerializedEmulatorSave = {
    format: SAVE_FORMAT,
    conflictCopy: record.conflictCopy,
    version: record.slotData?.length ? SLOTS_FORMAT_VERSION : SAVE_FORMAT_VERSION,
    gameId: record.gameId,
    gameName: record.gameName,
    label: record.label,
    ...(record.state ? { state: bytesToBase64(record.state) } : {}),
    ...(record.sram ? { sram: bytesToBase64(record.sram) } : {}),
    ...(record.slotData?.length
      ? {
          slots: record.slotData.map((entry) => ({
            slot: entry.slot,
            savedAt: entry.savedAt,
            ...(entry.state ? { state: bytesToBase64(entry.state) } : {}),
            ...(entry.thumbnail ? { thumbnail: bytesToBase64(entry.thumbnail) } : {}),
          })),
        }
      : {}),
  };
  return JSON.stringify(value);
};

const parseSerializedSlots = (value: unknown): EmulatorStateSlotData[] | undefined => {
  if (value === undefined) return undefined;
  const invalid = () => new Error("Invalid save-state slots in the EmulatorJS save file.");
  if (!Array.isArray(value)) throw invalid();
  const seen = new Set<number>();
  return value.map((entry) => {
    const { slot, savedAt, state, thumbnail } = (entry || {}) as Record<string, unknown>;
    if (!isStateSlot(slot) || seen.has(slot) || (slot > 1 && state === undefined)) throw invalid();
    seen.add(slot);
    return {
      slot,
      savedAt: typeof savedAt === "number" ? savedAt : 0,
      ...(slot > 1 ? { state: base64ToBytes(state, "save-state") } : {}),
      ...(thumbnail === undefined ? {} : { thumbnail: base64ToBytes(thumbnail, "thumbnail") }),
    };
  });
};

const parseEmulatorSaveJson = (serialized: string): unknown => {
  try {
    return JSON.parse(serialized);
  } catch (error) {
    throw new Error("The selected file is not valid JSON.", { cause: error });
  }
};

const isSaveHeader = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) &&
  value.format === SAVE_FORMAT &&
  typeof value.version === "number" &&
  SUPPORTED_SAVE_FORMAT_VERSIONS.includes(value.version);

// Older individual exports kept only the player-generated label after rewriting the ID.
const isConflictExport = (value: Record<string, unknown>) =>
  value.conflictCopy === true ||
  (value.conflictCopy === undefined &&
    !isConflictingCopy(String(value.gameId)) &&
    typeof value.label === "string" &&
    value.label.endsWith(" (conflicting copy)"));

const parseEmulatorSaveExport = (value: unknown): EmulatorSaveRecord => {
  if (!isSaveHeader(value) || typeof value.gameId !== "string" || !value.gameId || typeof value.gameName !== "string") {
    throw new Error("The selected file is not a ROM Weaver EmulatorJS save.");
  }
  const state = value.state === undefined ? undefined : base64ToBytes(value.state, "save-state");
  const sram = value.sram === undefined ? undefined : base64ToBytes(value.sram, "SRAM");
  const slotData = parseSerializedSlots(value.slots);
  if (!(state || sram || slotData?.some((entry) => entry.state))) {
    throw new Error("The EmulatorJS save file contains no save-state or SRAM data.");
  }
  // Preserve an imported display label when present; otherwise use its game identity as the label.
  return {
    gameId: value.gameId,
    gameName: value.gameName,
    ...(isConflictExport(value) ? { conflictCopy: true } : {}),
    label: normalizeLabel(value.label, value.gameName),
    ...(state ? { state } : {}),
    ...(sram ? { sram } : {}),
    ...(slotData ? { slotData } : {}),
    updatedAt: Date.now(),
  };
};

/** The ID of the game a record belongs to, which a conflicting copy's own ID extends. */
const getSavedGameId = (recordId: string) => recordId.replace(/(\.chd)?-conflict(-\d+)?$/, "");

/** A conflicting copy exports as its game's own save by default. Importing that file then puts it to use. */
const createEmulatorSaveExport = (
  record: EmulatorSaveRecord,
  gameId = getSavedGameId(record.gameId),
): { blob: Blob; fileName: string } => {
  const gameName = gameId === record.gameId ? record.gameName : gameId;
  const safeName = record.label.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "");
  const redirected = gameId !== record.gameId && isConflictingCopy(record.gameId);
  const conflictCopy = redirected || (record.label.endsWith(" (conflicting copy)") ? false : undefined);
  const serialized = serializeEmulatorSave({ ...record, gameId, gameName, conflictCopy });
  const blob = new Blob([serialized], { type: "application/json" });
  // An import refuses a larger file. An export of one would be a backup that cannot be restored.
  if (record.slotData?.length && blob.size > MAX_IMPORT_BYTES) {
    throw new Error("This game's save states are too large for one backup file. Delete some slots first.");
  }
  return {
    blob,
    fileName: `${safeName || "emulator-save"}.rw-emulator-save.json`,
  };
};

const parseSerializedEmulatorSave = (serialized: string): EmulatorSaveRecord =>
  parseEmulatorSaveExport(parseEmulatorSaveJson(serialized));

const readEmulatorSaveJson = async (file: Blob): Promise<unknown> => {
  if (file.size > MAX_IMPORT_BYTES) throw new Error("The EmulatorJS save file is too large.");
  return parseEmulatorSaveJson(await file.text());
};

const occupiedSlotsOf = (record: EmulatorSaveRecord | undefined): number[] => {
  const slots = new Set<number>();
  if (record?.state) slots.add(1);
  for (const meta of record?.slots ?? []) slots.add(meta.slot);
  return [...slots];
};

const importedSlots = (current: EmulatorSaveRecord | undefined, incoming: EmulatorSaveRecord, conflict: boolean) => {
  const accepted = new Set(occupiedSlotsOf(incoming));
  if (conflict) {
    for (const slot of occupiedSlotsOf(current)) {
      const local = current?.slots?.find((meta) => meta.slot === slot)?.savedAt;
      const saved = incoming.slots?.find((meta) => meta.slot === slot)?.savedAt;
      if (!(local && saved && local <= saved)) accepted.delete(slot);
    }
  }
  return accepted;
};

/** Whether importing `incoming` replaces the stored in-game save or one of the stored save states. */
const importReplacesStoredData = (current: EmulatorSaveRecord, incoming: EmulatorSaveRecord): boolean => {
  if (current.sram && incoming.sram) return true;
  const accepted = importedSlots(
    current,
    { ...incoming, slots: incoming.slotData?.map((entry) => ({ ...entry, size: 0 })) },
    !!incoming.conflictCopy,
  );
  return occupiedSlotsOf(current).some((slot) => accepted.has(slot));
};

const notifyImportedSave = (next: EmulatorSaveRecord, accepted: Set<number>, slotData: EmulatorStateSlotData[]) => {
  const { gameId } = next;
  if (next.sram) notifySaveSync({ data: new Uint8Array(next.sram), gameId, kind: "sram" });
  for (const slot of accepted) {
    const data = slot === 1 ? next.state : slotData.find((entry) => entry.slot === slot)?.state;
    if (data) notifySaveSync({ gameId, kind: "state", slot });
  }
};

const retainedSram = (current: EmulatorSaveRecord | undefined, incoming: EmulatorSaveRecord) =>
  current?.sram && !incoming.sram ? { sram: current.sram, updatedAt: current.updatedAt } : {};

const writeEmulatorSave = async (record: EmulatorSaveRecord): Promise<void> => {
  const slotData = record.slotData ?? [];
  const { gameId, gameName, label } = record;
  const blobs: [number, string, StoredStateBlob][] = [];
  const slots = slotData.flatMap((entry): EmulatorStateSlotMeta[] => {
    const size = entry.slot === 1 ? record.state?.byteLength : entry.state?.byteLength;
    if (size === undefined) return [];
    const blob: StoredStateBlob = {
      ...(entry.slot > 1 ? { data: copyBytes(entry.state) } : {}),
      ...(entry.thumbnail ? { thumbnail: copyBytes(entry.thumbnail) } : {}),
    };
    const key = blob.data || blob.thumbnail ? createStateKey(gameId, entry.slot) : undefined;
    if (key) blobs.push([entry.slot, key, blob]);
    return [{ slot: entry.slot, size, savedAt: entry.savedAt, ...(key ? { key } : {}) }];
  });
  const next = normalizeRecord({
    gameId,
    gameName,
    label,
    state: record.state,
    sram: record.sram,
    slots,
    updatedAt: Date.now(),
  });
  if (!next) throw new Error("The EmulatorJS save record is incomplete.");
  let accepted = new Set<number>();
  await runStateTransaction((stores) => {
    const request = stores.games.get(gameId);
    request.onsuccess = () => {
      const current = normalizeRecord(request.result);
      accepted = importedSlots(current, next, !!record.conflictCopy);
      for (const [slot, key, blob] of blobs) {
        if (accepted.has(slot)) putStateBlob(stores.states, key, blob);
      }
      const written = {
        ...next,
        ...retainedSram(current, next),
        state: accepted.has(1) ? next.state : current?.state,
        slots: mergeSlots(
          {
            ...next,
            state: accepted.has(1) ? next.state : undefined,
            slots: next.slots?.filter(({ slot }) => accepted.has(slot)),
          },
          current,
        ),
        ...gameKeyField(gameId, current),
        recent: current?.recent,
        ...placesAfterSaveChange(current, next.sram),
      };
      putRecordListing(stores, written, {
        additions: replacedSave(current, written),
        done: () =>
          deleteUnreferenced(
            { blobs: stores.states, games: stores.games },
            { gameId: written.gameId, keys: slotKeys(current) },
          ),
      });
    };
  });
  announceSaves(gameId);
  notifyImportedSave(next, accepted, slotData);
};

/** A backup from before states were packed holds them as the core gave them. */
const withPackedStates = async (record: EmulatorSaveRecord): Promise<EmulatorSaveRecord> => {
  const slotData: EmulatorStateSlotData[] = [];
  for (const entry of record.slotData ?? []) {
    slotData.push(entry.state ? { ...entry, state: await packState(new Uint8Array(entry.state)) } : entry);
  }
  return {
    ...record,
    ...(record.state ? { state: await packState(new Uint8Array(record.state)) } : {}),
    ...(record.slotData ? { slotData } : {}),
  };
};

const storeImportedEmulatorSave = async (record: EmulatorSaveRecord): Promise<EmulatorSaveRecord> => {
  if (record.gameId === PS2_MEMORY_CARD_ID && record.sram) assertPs2MemoryCard(record.sram);
  await writeEmulatorSave(await withPackedStates(record));
  announceImportedStates(record.gameId);
  return record;
};

const importEmulatorSave = async (file: Blob): Promise<EmulatorSaveRecord> =>
  storeImportedEmulatorSave(parseEmulatorSaveExport(await readEmulatorSaveJson(file)));

const normalizeSha1 = (value: unknown): string => {
  if (typeof value !== "string") throw new Error("The emulator save import requires a SHA-1 checksum.");
  const normalized = value.trim().toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(normalized)) {
    throw new Error("The emulator save import requires a 40-character SHA-1 checksum.");
  }
  return normalized;
};

const isBlobLike = (value: unknown): value is Blob => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { arrayBuffer?: unknown; size?: unknown };
  return typeof candidate.arrayBuffer === "function" && typeof candidate.size === "number";
};

const getImportSize = (value: unknown): number | undefined => {
  if (isBlobLike(value)) return value.size;
  if (value instanceof ArrayBuffer) return value.byteLength;
  if (ArrayBuffer.isView(value)) return value.byteLength;
  return undefined;
};

const validateImportSize = (size: number, maxBytes: number): void => {
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error("The uploaded emulator save is empty.");
  if (size > maxBytes) throw new Error("The uploaded emulator save is too large.");
};

const readImportBytes = async (value: unknown, maxBytes = MAX_IMPORT_BYTES): Promise<Uint8Array> => {
  const size = getImportSize(value);
  if (size === undefined) throw new Error("The uploaded emulator save is not valid byte data.");
  validateImportSize(size, maxBytes);

  if (isBlobLike(value)) {
    const bytes = copyBytes(await value.arrayBuffer());
    if (!bytes) throw new Error("The uploaded emulator save is not valid byte data.");
    validateImportSize(bytes.byteLength, maxBytes);
    return bytes;
  }
  const bytes = copyBytes(value as ArrayBuffer | ArrayBufferView);
  if (!bytes) throw new Error("The uploaded emulator save is not valid byte data.");
  return bytes;
};

const normalizePendingText = (value: unknown, label: string, maxLength: number): string => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`The pending test save requires a ${label}.`);
  const normalized = value.trim();
  if (normalized.length > maxLength) throw new Error(`The pending test save ${label} is too long.`);
  return normalized;
};

const copyPendingTestSave = (save: PendingTestSave): PendingTestSave => ({
  bytes: new Uint8Array(save.bytes),
  fileName: save.fileName,
  ...(save.platform ? { platform: save.platform, gameId: save.gameId } : {}),
  ...(save.romSha1 ? { romSha1: save.romSha1 } : {}),
  updatedAt: save.updatedAt,
  ...(save.slot ? { slot: save.slot } : {}),
  ...(save.memoryOnly ? { memoryOnly: true } : {}),
});

const normalizePendingTestSave = (value: unknown): PendingTestSave | undefined => {
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as Partial<PendingTestSave>;
  const bytes = copyBytes(candidate.bytes);
  if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_IMPORT_BYTES) return undefined;
  if (
    typeof candidate.fileName !== "string" ||
    !candidate.fileName ||
    candidate.fileName.length > MAX_LABEL_LENGTH ||
    (candidate.platform !== undefined &&
      (typeof candidate.platform !== "string" ||
        !candidate.platform ||
        candidate.platform.length > 128 ||
        typeof candidate.gameId !== "string" ||
        !candidate.gameId ||
        candidate.gameId.length > MAX_LABEL_LENGTH)) ||
    (candidate.romSha1 !== undefined && !/^[a-f0-9]{40}$/.test(candidate.romSha1)) ||
    typeof candidate.updatedAt !== "number" ||
    !Number.isFinite(candidate.updatedAt)
  ) {
    return undefined;
  }
  return {
    bytes,
    fileName: candidate.fileName,
    ...(candidate.platform ? { platform: candidate.platform, gameId: candidate.gameId } : {}),
    ...(candidate.romSha1 ? { romSha1: candidate.romSha1 } : {}),
    updatedAt: candidate.updatedAt,
  };
};

const stagePendingTestSave = async (input: {
  data: Blob | ArrayBuffer | ArrayBufferView;
  fileName: string;
  platform?: string;
  gameId?: string;
  romSha1?: string;
  slot?: PendingSaveSlot;
}): Promise<PendingTestSave> => {
  const slot = input.slot ?? "handoff";
  const save: PendingTestSave = {
    bytes: await readImportBytes(input.data),
    fileName: normalizePendingText(input.fileName, "file name", MAX_LABEL_LENGTH),
    ...(input.platform === undefined && input.gameId === undefined
      ? {}
      : {
          platform: normalizePendingText(input.platform, "platform", 128),
          gameId: normalizePendingText(input.gameId, "game ID", MAX_LABEL_LENGTH),
        }),
    ...(input.romSha1 === undefined ? {} : { romSha1: normalizeSha1(input.romSha1) }),
    slot,
    updatedAt: Date.now(),
  };
  if (!saveStorageEnabled) {
    // With save storage off the held save MUST NOT outlive the page; Test warns that a reload loses it.
    memoryPendingTestSaves.set(slot, copyPendingTestSave({ ...save, memoryOnly: true }));
    await runTransaction(
      "readwrite",
      (store) => store.delete(PENDING_TEST_SAVE_KEYS[slot]),
      PENDING_TEST_SAVE_STORE_NAME,
    ).catch((error) =>
      logger.warn("could not clear the stored held save", {
        message: error instanceof Error ? error.message : String(error),
        slot,
      }),
    );
    return copyPendingTestSave({ ...save, memoryOnly: true });
  }
  memoryPendingTestSaves.delete(slot);
  await runTransaction(
    "readwrite",
    (store) => store.put(copyPendingTestSave(save), PENDING_TEST_SAVE_KEYS[slot]),
    PENDING_TEST_SAVE_STORE_NAME,
  );
  return copyPendingTestSave(save);
};

const readPendingSlot = async (slot: PendingSaveSlot): Promise<PendingTestSave | undefined> => {
  const memory = memoryPendingTestSaves.get(slot);
  if (memory) return copyPendingTestSave(memory);
  const value = await readTransaction<unknown>(
    (store) => store.get(PENDING_TEST_SAVE_KEYS[slot]),
    PENDING_TEST_SAVE_STORE_NAME,
  );
  const save = normalizePendingTestSave(value);
  return save ? copyPendingTestSave({ ...save, slot }) : undefined;
};

/** Every held save, newest first, so a caller can pick the one that fits and leave the rest held. */
const readPendingTestSaves = async (): Promise<PendingTestSave[]> => {
  const results = await Promise.allSettled(
    (Object.keys(PENDING_TEST_SAVE_KEYS) as PendingSaveSlot[]).map(readPendingSlot),
  );
  const held = results.flatMap((result) => (result.status === "fulfilled" && result.value ? [result.value] : []));
  // Memory-held saves survive unreadable storage. An enabled store surfaces failures when nothing is held.
  const failure = results.find((result) => result.status === "rejected");
  if (failure && !held.length && saveStorageEnabled) throw failure.reason;
  return held.sort((left, right) => right.updatedAt - left.updatedAt);
};

const readPendingTestSave = async (): Promise<PendingTestSave | undefined> => (await readPendingTestSaves())[0];

/** Clears one slot, or both when none is named. */
const clearPendingTestSave = async (slot?: PendingSaveSlot): Promise<void> => {
  const slots = slot ? [slot] : (Object.keys(PENDING_TEST_SAVE_KEYS) as PendingSaveSlot[]);
  const pendingMemory = new Map(slots.map((name) => [name, memoryPendingTestSaves.get(name)]));
  const memoryOnly = slots.every((name) => pendingMemory.get(name) !== undefined);
  try {
    await runTransaction(
      "readwrite",
      (store) => {
        for (const name of slots) store.delete(PENDING_TEST_SAVE_KEYS[name]);
      },
      PENDING_TEST_SAVE_STORE_NAME,
    );
  } catch (error) {
    if (!memoryOnly) throw error;
    logger.warn("could not clear the stored held save", {
      message: error instanceof Error ? error.message : String(error),
      slots,
    });
  }
  for (const name of slots) {
    if (memoryPendingTestSaves.get(name) === pendingMemory.get(name)) memoryPendingTestSaves.delete(name);
  }
};

const importEmulatorSavePart = async ({
  part,
  sha1,
  data,
  slot = 1,
}: EmulatorSavePartImport): Promise<EmulatorSaveRecord> => {
  if (part !== "sram" && part !== "state") throw new Error("The emulator save part is not supported.");
  const gameId = normalizeSha1(sha1);
  const bytes = await readImportBytes(data, part === "state" ? MAX_STATE_FILE_BYTES : MAX_IMPORT_BYTES);
  if (part === "state" && slot !== 1) {
    const previous = await readEmulatorSave(gameId);
    await saveEmulatorStateSlot({
      data: bytes,
      gameId,
      gameName: previous?.gameName ?? gameId,
      label: previous?.label ?? IMPORTED_SAVE_LABEL,
      slot,
    });
    const record = await readEmulatorSave(gameId);
    if (!record) throw new Error("The imported save state was not stored.");
    announceImportedStates(gameId);
    return record;
  }
  const record = await updatePart(
    part,
    {
      data: part === "state" ? await packState(new Uint8Array(bytes)) : bytes,
      gameId,
      gameName: gameId,
      label: IMPORTED_SAVE_LABEL,
    },
    { preserveMetadata: true, markStopOutdated: true },
  );
  announceImportedStates(gameId);
  return record;
};

/**
 * A dropped raw save is stored for its ROM so later progress persists. A ROM that already has stored SRAM
 * MUST keep it, so the upload then only plays as a preview, as it does while save storage is off or fails.
 */
const loadDroppedSram = async (saveId: string, data: Uint8Array, label: string): Promise<"preview" | "stored"> => {
  if (saveId !== PS2_MEMORY_CARD_ID) return storeOrPreviewDroppedSram(normalizeSha1(saveId), data, label);
  assertPs2MemoryCard(data);
  return storeOrPreviewDroppedSram(PS2_MEMORY_CARD_ID, data, PS2_MEMORY_CARD_LABEL);
};

/** Replaces the memory card every PS2 game shares with a raw `.ps2` card image. */
const importPs2MemoryCard = async (data: unknown): Promise<EmulatorSaveRecord> => {
  const bytes = await readImportBytes(data);
  assertPs2MemoryCard(bytes);
  return updatePart("sram", {
    data: bytes,
    gameId: PS2_MEMORY_CARD_ID,
    gameName: PS2_MEMORY_CARD_ID,
    label: PS2_MEMORY_CARD_LABEL,
  });
};

const storeOrPreviewDroppedSram = async (
  gameId: string,
  data: Uint8Array,
  label: string,
): Promise<"preview" | "stored"> => {
  try {
    if (saveStorageEnabled) {
      // One transaction decides and writes, so an in-game save arriving meanwhile is never overwritten.
      const { written } = await updatePartResult(
        "sram",
        { data, gameId, gameName: gameId, label },
        { keepExisting: true, markStopOutdated: true },
      );
      if (written) {
        clearEmulatorSavePreview(gameId);
        logger.debug("stored dropped SRAM", { gameId, size: data.byteLength });
        return "stored";
      }
    }
  } catch (error) {
    logger.warn("could not store dropped SRAM; previewing it instead", {
      gameId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
  setEmulatorSavePreview(gameId, data);
  logger.debug("previewing dropped SRAM", { gameId, saveStorageEnabled, size: data.byteLength });
  return "preview";
};

const isSaveMessage = (value: unknown): value is EmulatorSaveMessage => {
  if (!value || typeof value !== "object") return false;
  const message = value as Partial<EmulatorSaveMessage>;
  return message.source === MESSAGE_SOURCE && typeof message.kind === "string" && typeof message.gameId === "string";
};

type PlayerSaveKind = "save-sram" | "save-state";

type EmulatorSaveBridgeEvents = {
  /** This player runs without its stored save, because that save could not be read. */
  onReadFailed?: () => void;
  /** The stored card could not be used and was set aside, so this player runs on a new one. */
  onCardSetAside?: () => void;
  /** A save this player made was not stored, for example because the storage is full. */
  onWriteFailed?: (error: unknown, kind: PlayerSaveKind) => void;
  /** Storage holds this player's latest save of this kind. */
  onWriteStored?: (kind: PlayerSaveKind) => void;
  /** The state a Resume starts from. The player loads it straight after its stored save. */
  takeResumeState?: () => Uint8Array | undefined;
};

type EmulatorSaveSession = {
  frame: HTMLIFrameElement;
  source: Window;
  gameId: string;
  origin: string;
  active: boolean;
  events: EmulatorSaveBridgeEvents;
  /**
   * The stored SRAM as this player last read or wrote it. Unset while it plays an unstored save.
   * Empty when the stored save was not read, which keeps this player's saves off it.
   */
  stored?: { sram?: Uint8Array };
  /** This player changed the stored SRAM and has not put it on the recent list. */
  isUnlisted?: boolean;
  /** The player resumed a place older than the stored save, so what it holds MUST NOT replace that save. */
  keepsApart?: boolean;
  /** Where this player's saves go once something else has changed the game's stored save. */
  conflictId?: string;
  /** The player's latest write, which can still be running when the player is removed. */
  write?: Promise<boolean>;
  /** The place that this player returns to, from the answer with its save until it gets the place. */
  place?: Uint8Array;
};

/** The latest state write of any player. Apart from the memory writes, which MUST NOT wait while a state is packed. */
let stateWrite: Promise<unknown> | undefined;

/** Settles once the save of the last removed player is stored. A new player MUST NOT read its save before that. */
let finalSave: Promise<void> | undefined;

const isCurrentSession = (session: EmulatorSaveSession) =>
  session.active && session.frame.isConnected && session.frame.contentWindow === session.source;

const postToSession = (session: EmulatorSaveSession, message: unknown, transfer: Transferable[] = []) => {
  if (!isCurrentSession(session)) return;
  // Opaque sandbox origins cannot be named as a postMessage target. The exact
  // registered iframe window remains the authority in that case.
  const origin = session.origin === "null" ? "*" : session.origin;
  session.source.postMessage(message, origin, ...(transfer.length ? [transfer] : []));
};

/** WebKit can lose its database connection, and only the next open makes a new one. So retry a failed read. */
const PLAYER_READ_RETRY_DELAYS_MS = [100, 500];

const readPlayerSave = async (gameId: string): Promise<EmulatorSaveRecord | undefined> => {
  for (const delayMs of PLAYER_READ_RETRY_DELAYS_MS) {
    try {
      return await readEmulatorSave(gameId);
    } catch (error) {
      logger.warn("could not read a stored save for its game; trying again", {
        gameId,
        message: error instanceof Error ? error.message : String(error),
      });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return readEmulatorSave(gameId);
};

const reportFailedRead = (session: EmulatorSaveSession, error: unknown) => {
  logger.warn("could not read the stored save; the game's own saves go beside it", {
    gameId: session.gameId,
    message: error instanceof Error ? error.message : String(error),
  });
  if (isCurrentSession(session)) session.events.onReadFailed?.();
};

/**
 * Moves a stored card of the wrong size off the shared card's key. It stays for export, and the next card can be
 * stored there. One transaction, so a card that another tab has since replaced stays where it is.
 */
const setAsidePs2MemoryCard = async (): Promise<void> => {
  await runTransaction("readwrite", (store) => {
    const request = store.get(PS2_MEMORY_CARD_ID);
    request.onsuccess = () => {
      const card = normalizeRecord(request.result);
      if (!card?.sram || card.sram.byteLength === PS2_MEMORY_CARD_BYTES) return;
      const gameName = `${PS2_MEMORY_CARD_ID}-conflict`;
      const aside = { ...card, gameName, label: `${PS2_MEMORY_CARD_LABEL} (wrong size)` };
      storeConflict(store, PS2_MEMORY_CARD_ID, aside, { onStored: () => store.delete(PS2_MEMORY_CARD_ID) });
    };
  });
};

/**
 * The card a PS2 game boots with: a dropped card playing as a preview, else the stored card, else an erased one,
 * which the game offers to format. A stored card of the wrong size is set aside first. After a failed read the game's
 * saves go beside the stored card, never over it.
 */
const readPs2MemoryCard = async (session: EmulatorSaveSession): Promise<Uint8Array<ArrayBuffer>> => {
  const preview = savePreviews.get(PS2_MEMORY_CARD_ID);
  if (preview) return new Uint8Array(preview);
  const erased = new Uint8Array(PS2_MEMORY_CARD_BYTES).fill(0xff);
  if (!saveStorageEnabled) return erased;
  if (finalSave) await finalSave;
  if (session.write) await Promise.allSettled([session.write]);
  let stored: Uint8Array | undefined;
  try {
    stored = (await readPlayerSave(PS2_MEMORY_CARD_ID))?.sram;
    if (stored && stored.byteLength !== PS2_MEMORY_CARD_BYTES) {
      await setAsidePs2MemoryCard();
      stored = undefined;
      if (isCurrentSession(session)) session.events.onCardSetAside?.();
    }
  } catch (error) {
    reportFailedRead(session, error);
    session.stored = {};
    session.conflictId = undefined;
    return erased;
  }
  session.stored = { sram: stored };
  session.conflictId = undefined;
  return stored ? new Uint8Array(stored) : erased;
};

/** Whether `bytes` hold a formatted card. Its size and geometry may still differ from the player's. */
const isPs2MemoryCard = (bytes: Uint8Array): boolean =>
  PS2_MEMORY_CARD_MAGIC === String.fromCharCode(...bytes.subarray(0, PS2_MEMORY_CARD_MAGIC.length));

/** The formatted card in storage, if there is one. An imported export is added to it, never to a preview. */
const readStoredPs2MemoryCard = async (): Promise<Uint8Array | undefined> => {
  if (finalSave) await finalSave;
  const card = (await readEmulatorSave(PS2_MEMORY_CARD_ID))?.sram;
  return card && isPs2MemoryCard(card) ? card : undefined;
};

/** The formatted card that the next PS2 game plays with, if there is one. A dropped export is added to it. */
const readCurrentPs2MemoryCard = async (): Promise<Uint8Array | undefined> => {
  const preview = savePreviews.get(PS2_MEMORY_CARD_ID);
  if (preview) return isPs2MemoryCard(preview) ? preview : undefined;
  if (!saveStorageEnabled) return undefined;
  try {
    return await readStoredPs2MemoryCard();
  } catch (error) {
    logger.warn("could not read the stored PS2 memory card; starting a new one", {
      message: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
};

/** Drops the session's stored copy when the save it is about to load is not the stored one. */
const resetUnstoredSession = (session: EmulatorSaveSession) => {
  if (savePreviews.has(session.gameId)) session.stored = undefined;
  // Save storage can be turned on mid-game. The game does not hold the save stored before that.
  else if (!saveStorageEnabled) session.stored = {};
};

const isMessageFromSession = (
  event: MessageEvent<unknown>,
  session: EmulatorSaveSession,
): event is MessageEvent<EmulatorSaveMessage> => {
  if (!isCurrentSession(session) || event.source !== session.source || event.origin !== session.origin) return false;
  return isSaveMessage(event.data) && event.data.gameId === session.gameId;
};

/** What a player asked to load: SRAM, the last stored state, or a later slot. The bytes are the caller's own. */
const readRequestedPart = async (
  kind: "load-sram" | "load-state",
  record: EmulatorSaveRecord | undefined,
  gameId: string,
  slot = 1,
) => {
  // A copy, because the session keeps the SRAM it loaded.
  if (kind === "load-sram") return copyBytes(record?.sram);
  const state = slot > 1 ? await readStoredStateSlot(gameId, slot) : record?.state;
  return state && unpackState(state);
};

const warnListing = (error: unknown) =>
  logger.warn("could not list a recent save", { message: error instanceof Error ? error.message : String(error) });

/** Notes the save that a starting game loads. A save that is not listed yet joins the list here. */
const startSession = async (session: EmulatorSaveSession, record: EmulatorSaveRecord | undefined, history = false) => {
  session.stored = { sram: record?.sram };
  session.isUnlisted = false;
  session.conflictId = undefined;
  undoneCopies.delete(session.gameId);
  if (!(history && record?.sram)) return;
  await addEmulatorRecentSave(session.gameId, { data: record.sram, savedAt: record.updatedAt }).catch(warnListing);
};

/** Reports a failed read to a player that holds no save yet. A player that already holds one keeps it. */
const acceptFailedRead = (session: EmulatorSaveSession, kind: "load-sram" | "load-state", error: unknown) => {
  if (kind === "load-state" || session.stored) throw error;
  reportFailedRead(session, error);
  session.stored = {};
};

/** A state can be 150 MB, so its memory moves to the player. `data` MUST own its buffer. */
const moveState = (data: Uint8Array | null): Transferable[] => (data ? [data.buffer as ArrayBuffer] : []);

/** The writes that a load MUST wait for. Only a state load needs the state ones, which can take long. */
const earlierWrites = (session: EmulatorSaveSession, kind: "load-sram" | "load-state") =>
  [session.write, kind === "load-state" ? stateWrite : undefined].filter((write) => write !== undefined);

const replyToPlayer = (
  session: EmulatorSaveSession,
  { data, kind, slot }: { data: Uint8Array | null; kind: "load-sram" | "load-state"; slot?: number },
) =>
  postToSession(
    session,
    {
      data,
      gameId: session.gameId,
      kind,
      source: MESSAGE_SOURCE,
      ...(slot ? { slot } : {}),
      // The player takes no stop state while it plays a save that is not stored.
      ...(kind === "load-sram" && savePreviews.has(session.gameId) ? { preview: true } : {}),
      // The place comes in a message of its own. Until then, a state of this player would hold the game's start.
      ...(kind === "load-sram" && session.place ? { returnsToPlace: true } : {}),
    },
    kind === "load-state" ? moveState(data) : [],
  );

const answerSaveRequest = async (
  session: EmulatorSaveSession,
  kind: "load-sram" | "load-state",
  { slot, history }: { slot?: number; history?: boolean } = {},
) => {
  const { gameId } = session;
  const reply = (data: Uint8Array | null) => {
    if (kind === "load-sram") session.place = copyBytes(session.events.takeResumeState?.());
    replyToPlayer(session, { data, kind, slot });
  };
  if (kind === "load-sram") {
    resetUnstoredSession(session);
    if (gameId === PS2_MEMORY_CARD_ID) {
      reply(await readPs2MemoryCard(session));
      return;
    }
    const preview = savePreviews.get(gameId);
    if (preview) {
      reply(new Uint8Array(preview));
      return;
    }
  }
  if (!saveStorageEnabled) {
    reply(null);
    return;
  }
  if (finalSave) await finalSave;
  const writes = earlierWrites(session, kind);
  if (writes.length) await Promise.allSettled(writes);
  let record: EmulatorSaveRecord | undefined;
  try {
    record = await readPlayerSave(gameId);
  } catch (error) {
    acceptFailedRead(session, kind, error);
    reply(null);
    return;
  }
  if (kind === "load-sram") await startSession(session, record, history);
  reply((await readRequestedPart(kind, record, gameId, slot)) ?? null);
};

const createSramUpdate = ({ gameId, gameLabel, gameName }: EmulatorSaveMessage, data: Uint8Array) => {
  const isPs2Card = gameId === PS2_MEMORY_CARD_ID;
  if (isPs2Card) assertPs2MemoryCard(data);
  const name = gameName || gameId;
  return { data, gameId, gameName: name, label: isPs2Card ? PS2_MEMORY_CARD_LABEL : gameLabel || name };
};

const isSameSram = (sram: Uint8Array, other: Uint8Array | undefined) => !!other && bytesEqual(sram, other);

/** What the player's SRAM counts as having loaded. Nothing after an older place, until a conflicting copy takes its saves. */
const readLoadedSram = ({ keepsApart, conflictId }: EmulatorSaveSession, stored: { sram?: Uint8Array }) =>
  keepsApart && !conflictId ? undefined : stored.sram;

/** Where a player's SRAM goes, given what storage holds now and what the player last read or wrote. */
const choosePlayerSramTarget = (
  data: Uint8Array,
  { current, isUndone, loaded }: { current?: Uint8Array; isUndone: boolean; loaded?: Uint8Array },
): "conflict" | "none" | "refused" | "save" => {
  const hasProgress = !isSameSram(data, loaded);
  // Blank memory MUST NOT replace a save. An old state brings back the save memory of its own time.
  if (current && isBlankSram(data) && !isBlankSram(current)) return "refused";
  // Nor is a new memory card a save. One with a deleted save is the player's change, so it is stored.
  if (!(current || loaded) && isNewSaveCard(data)) return "refused";
  const canStore = current ? isBlankSram(current) || isSameSram(current, loaded) : hasProgress;
  if (canStore && !isUndone) return "save";
  // Without progress of its own, this player has nothing to keep.
  if (!hasProgress || isEmptySram(data) || isSameSram(data, current)) return "none";
  return "conflict";
};

type EmulatorSaveSyncEvent =
  | { kind: "adopted"; fromGameId: string; toGameId: string }
  | { kind: "sram"; gameId: string; data: Uint8Array }
  | { kind: "sram-conflict"; gameId: string }
  | { kind: "sram-removed"; gameId: string }
  | { kind: "state"; gameId: string; slot: number }
  | { kind: "state-deleted"; gameId: string; slot: number };

const saveSyncObservers = new Set<(event: EmulatorSaveSyncEvent) => void>();

/** Observes committed IndexedDB save/state mutations so optional disk sync stays decoupled from IndexedDB writes. */
const registerEmulatorSaveSyncObserver = (observer: (event: EmulatorSaveSyncEvent) => void): (() => void) => {
  saveSyncObservers.add(observer);
  return () => {
    saveSyncObservers.delete(observer);
  };
};

const SAVE_STEPS: Record<EmulatorSaveSyncEvent["kind"], string> = {
  adopted: "moved a save to its shared ID",
  sram: "stored the in-game save",
  "sram-conflict": "stored the in-game save as a second copy",
  "sram-removed": "removed the in-game save",
  state: "stored a save state",
  "state-deleted": "deleted a save state",
};

const notifySaveSync = (event: EmulatorSaveSyncEvent): void => {
  logStep("emulator", SAVE_STEPS[event.kind], "data" in event ? { size: event.data.byteLength } : undefined);
  for (const observer of saveSyncObservers) {
    try {
      observer(event);
    } catch (error) {
      logger.warn("emulator save sync observer failed", {
        kind: event.kind,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
};

const notifyPlayerSramOutcome = ({
  conflictId,
  data,
  gameId,
  outcome,
}: {
  conflictId: string | undefined;
  data: Uint8Array;
  gameId: string;
  outcome: "conflict" | "none" | "refused" | "save";
}) => {
  if (outcome === "save" && !conflictId) notifySaveSync({ data: new Uint8Array(data), gameId, kind: "sram" });
  else if (outcome === "conflict" || (outcome === "save" && conflictId)) {
    notifySaveSync({ gameId, kind: "sram-conflict" });
  }
};

/**
 * Stores a player's SRAM over the save it last read or wrote. When another tab or an import has changed that save
 * since, the changed one stays. What this player saved goes to a conflicting copy, which its later saves update.
 */
const storePlayerSram = async (message: EmulatorSaveMessage, data: Uint8Array, session: EmulatorSaveSession) => {
  const update = createSramUpdate(message, data);
  const { conflictId, gameId, stored } = session;
  if (!stored) {
    await saveEmulatorSram(update);
    session.isUnlisted = true;
    session.stored = { sram: data };
    return;
  }
  const own = {
    gameId,
    gameName: update.gameName,
    label: update.label,
    sram: data,
    ...gameKeyField(gameId),
    updatedAt: Date.now(),
  };
  const copy = { ...own, ...conflictingCopyNames(gameId, update.label) };
  const saveId = conflictId ?? gameId;
  // A player that still holds an undone copy MUST NOT bring it back.
  const isUndone = !conflictId && undoneCopies.has(gameId);
  let nextConflictId = conflictId;
  let outcome: "conflict" | "none" | "refused" | "save" = "none";
  let isRefused = false;
  await runStateTransaction((stores) => {
    const request = stores.games.get(saveId);
    request.onsuccess = () => {
      const previous = normalizeRecord(request.result);
      const loaded = readLoadedSram(session, stored);
      const target = choosePlayerSramTarget(data, { current: previous?.sram, isUndone, loaded });
      outcome = target;
      isRefused = target === "refused";
      if (target === "save") {
        const places = placesAfterSaveChange(previous, data);
        const next = { ...previous, ...(conflictId ? copy : own), ...places, gameId: saveId };
        putRecordListing(stores, next, { additions: message.replaced ? replacedSave(previous, next) : [] });
        return;
      }
      if (target === "conflict") {
        // The copy shares the current states until either record replaces them.
        const onStored = (storedId: string) => {
          nextConflictId = storedId;
        };
        storeConflict(stores.games, gameId, { ...previous, ...copy }, { onStored, reusesSameSram: true });
      }
    };
  });
  if (nextConflictId !== conflictId) {
    logger.warn("the stored save changed while its game ran; kept the game's save as a conflicting copy", {
      conflictId: nextConflictId,
      gameId,
    });
  }
  session.conflictId = nextConflictId;
  notifyPlayerSramOutcome({ conflictId, data, gameId, outcome });
  if (isRefused) return;
  session.isUnlisted ||= !isSameSram(data, stored.sram);
  session.stored = { sram: data };
};

const announce = (name: string, detail: Record<string, unknown>) => {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(name, { detail }));
};
/** The views of a game listen for its own ID. They also do so while its saves go to a conflicting copy. */
const announceSaves = (gameId: string) =>
  announce(EMULATOR_SAVES_CHANGED_EVENT, { gameId: gameId.replace(CONFLICTING_COPY, "") });
/** Like [announceEmulatorStates], for a save that came from a file and replaced what the player knew. */
const announceImportedStates = (gameId: string) =>
  announce(EMULATOR_STATES_CHANGED_EVENT, { gameId, isImported: true, ok: true });
/** Tells every view of a game that its stored states changed. */
const announceEmulatorStates = (gameId: string) => announce(EMULATOR_STATES_CHANGED_EVENT, { gameId, ok: true });

/** Stores the state that a player sent. It takes `data`. */
const storePlayerState = async (message: EmulatorSaveMessage, data: Uint8Array, session: EmulatorSaveSession) => {
  const { gameId, slot } = message;
  const gameName = message.gameName || gameId;
  const update = { data, gameId, gameName, label: message.gameLabel || gameName };
  const suppressSync = savePreviews.has(gameId);
  let ok = false;
  try {
    if (slot === undefined) await saveEmulatorState(update, { suppressSync });
    else {
      await storeOwnedStateSlot(
        { ...update, slot, thumbnail: copyBytes(message.thumbnail as Uint8Array) },
        { suppressSync },
      );
    }
    ok = true;
  } finally {
    const host = session.frame.ownerDocument.defaultView;
    host?.dispatchEvent(new CustomEvent(EMULATOR_STATES_CHANGED_EVENT, { detail: { gameId, ok, slot: slot ?? 1 } }));
  }
};

/** Lists the save that a player just stored, in the record that took it. */
const listPlayerSave = async (session: EmulatorSaveSession, data: Uint8Array): Promise<void> => {
  const saveId = session.conflictId ?? session.gameId;
  await addEmulatorRecentSave(saveId, { data, move: true, savedAt: Date.now() }, { onlyInUse: true });
  session.isUnlisted = false;
};

/** Resolves to false for a save that is not meant to be stored. */
const storePlayerSave = async (message: EmulatorSaveMessage, session: EmulatorSaveSession): Promise<boolean> => {
  // A state comes with memory of its own, and a large one MUST NOT be copied once more.
  const data = message.kind === "save-state" ? viewBytes(message.data) : copyBytes(message.data);
  if (!(saveStorageEnabled && data)) return false;
  const { gameId } = message;
  // A preview is a test of a save. The game's writes MUST NOT replace the stored one.
  const isPreview = savePreviews.has(gameId);
  // Each write compares the stored save with the one before it.
  await Promise.allSettled([message.kind === "save-state" ? stateWrite : session.write]);
  if (message.kind === "save-state") {
    await storePlayerState(message, data, session);
    return true;
  }
  if (isPreview) return false;
  if (message.kind === "settle-sram") {
    await listPlayerSave(session, data);
    return false;
  }
  await storePlayerSram(message, data, session);
  announceSaves(gameId);
  return true;
};

/** Stores a removed player's save, unless the player holds only what it read or wrote. */
const storeFinalSave = async (message: EmulatorSaveMessage, session: EmulatorSaveSession): Promise<boolean> => {
  const data = copyBytes(message.data);
  // Blank memory MUST NOT replace or stand in for a real save.
  if (!data || isBlankSram(data)) return false;
  await Promise.allSettled([finalSave, session.write]);
  if (!session.stored) return false;
  const { sram } = session.stored;
  if (!(sram && bytesEqual(sram, data))) await storePlayerSram(message, data, session);
  // No later check comes for this player. A save it has not listed is listed now. The save itself is stored. A list
  // that cannot be written MUST NOT count as a lost save.
  if (message.history && session.isUnlisted) await listPlayerSave(session, data).catch(warnListing);
  return true;
};

/** Tells the page how a player's write ended. */
const reportWrite = async (session: EmulatorSaveSession, kind: PlayerSaveKind, write: Promise<boolean>) => {
  try {
    if (await write) session.events.onWriteStored?.(kind);
  } catch (error) {
    session.events.onWriteFailed?.(error, kind);
    throw error;
  }
};

/**
 * Takes a closing player's save, which the player itself writes only every five minutes.
 * A direct call: the frame is gone before a posted reply could arrive.
 */
const takeFinalSave = (session: EmulatorSaveSession) => {
  if (!(saveStorageEnabled && isCurrentSession(session))) return;
  const warn = (error: unknown) =>
    logger.warn("EmulatorJS final save failed", { message: error instanceof Error ? error.message : String(error) });
  try {
    const player = session.source as Window & { __romWeaverTakeSave?: () => EmulatorSaveMessage | null };
    const message = player.__romWeaverTakeSave?.();
    if (message) finalSave = reportWrite(session, "save-sram", storeFinalSave(message, session)).catch(warn);
  } catch (error) {
    warn(error);
  }
};

/** The mounted players. The page takes a player's save before it replaces the stored one. */
const players = new Map<string, EmulatorSaveSession>();

/** Whether a mounted player has read this game's save, and so holds it in memory. */
const isEmulatorSaveInPlayer = (gameId: string): boolean => players.get(gameId)?.stored !== undefined;

/** The record that holds what the running game saves. That is its conflicting copy, once it has one. */
const getRunningSaveId = (gameId: string): string => {
  const session = players.get(gameId);
  return (session && isCurrentSession(session) && session.conflictId) || gameId;
};

/** Takes what a running player holds and starts to store it. */
const startSaveFlush = (session: EmulatorSaveSession, { lists = true } = {}) => {
  if (!(saveStorageEnabled && isCurrentSession(session))) return undefined;
  const player = session.source as Window & { __romWeaverTakeSave?: () => EmulatorSaveMessage | null };
  const message = player.__romWeaverTakeSave?.();
  if (!message) return undefined;
  // In the write order, so a save that arrives meanwhile is compared with this one.
  // Without `history` the save is stored and stays unlisted.
  const write = storeFinalSave(lists ? message : { ...message, history: false }, session);
  session.write = write;
  return { message, write };
};

/** Stores what the running player of this game holds. A save made a moment ago then survives a restart. */
const flushEmulatorPlayerSave = async (gameId: string): Promise<void> => {
  const session = players.get(gameId);
  await (session && startSaveFlush(session))?.write;
};

/** Whether loading `data` brings back save memory older than the stored save that the player holds. */
const isOutdatedPlace = async ({ gameId, stored }: EmulatorSaveSession, data: Uint8Array): Promise<boolean> => {
  // A PlayStation state holds no memory card, so the player keeps the card it loaded.
  if (stored?.sram && isPsxCard(stored.sram)) return false;
  try {
    const { stop, earlier } = (await readEmulatorSave(gameId)) ?? {};
    for (const meta of [stop, earlier]) {
      if (!meta?.outdated) continue;
      const place = await readPlace(meta);
      if (place && isSameSram(place.data, data)) return true;
    }
    return false;
  } catch (error) {
    logger.warn("could not check the age of the stored place", { gameId, message: String(error) });
    return false;
  }
};

/** Call this before a running player loads the stored place, so an outdated one keeps its save apart. */
const keepEmulatorPlaceApart = async (gameId: string, data: Uint8Array): Promise<boolean> => {
  const session = players.get(gameId);
  if (!(session && (await isOutdatedPlace(session, data)))) return false;
  session.keepsApart = true;
  return true;
};

const sendResumeState = async (session: EmulatorSaveSession) => {
  const data = session.place;
  if (!data) return;
  delete session.place;
  // Loading it brings the older save memory back.
  if (await isOutdatedPlace(session, data)) session.keepsApart = true;
  // Without data the player reports the failed resume, and takes auto saves again.
  const state = await unpackState(data).catch((error) => {
    logger.warn("could not unpack the stored place", { gameId: session.gameId, message: String(error) });
    return null;
  });
  postToSession(
    session,
    { data: state, gameId: session.gameId, kind: "load-state", resume: true, source: MESSAGE_SOURCE },
    moveState(state),
  );
};

const handleSaveMessage = async (event: MessageEvent<unknown>, session: EmulatorSaveSession) => {
  if (!isMessageFromSession(event, session)) return;
  const { kind } = event.data;
  if (kind === "save-state" || kind === "save-sram") {
    const write = storePlayerSave(event.data, session);
    if (kind === "save-state") stateWrite = write;
    else session.write = write;
    try {
      await reportWrite(session, kind, write);
    } catch (error) {
      // The player forgets what it last sent, so its next check sends the save again.
      postToSession(session, { gameId: session.gameId, kind: "save-failed", source: MESSAGE_SOURCE });
      throw error;
    }
  }
  if (kind === "settle-sram") await storePlayerSave(event.data, session);
  if (kind === "request-load-sram") {
    await answerSaveRequest(session, "load-sram", { history: event.data.history });
    await sendResumeState(session);
  }
  if (kind === "request-load-state") {
    const slot = isStateSlot(event.data.slot) ? event.data.slot : undefined;
    try {
      await answerSaveRequest(session, "load-state", { slot });
    } catch (error) {
      // The load hotkey waits for an answer, and an empty one would say that the slot is empty.
      postToSession(session, { gameId: session.gameId, kind: "load-failed", slot, source: MESSAGE_SOURCE });
      throw error;
    }
  }
};

/** Register only the mounted srcdoc player; disposing it revokes pending replies. */
const registerEmulatorSaveBridge = (
  frame: HTMLIFrameElement,
  gameId: string,
  events: EmulatorSaveBridgeEvents = {},
): (() => void) => {
  const host = frame.ownerDocument.defaultView;
  const source = frame.contentWindow;
  if (!(host && source)) return () => undefined;
  const session: EmulatorSaveSession = {
    frame,
    source,
    gameId,
    origin: frame.hasAttribute("sandbox") && !frame.sandbox.contains("allow-same-origin") ? "null" : host.origin,
    active: true,
    events,
  };
  const listener = (event: MessageEvent<unknown>) => {
    void handleSaveMessage(event, session).catch((error) => {
      logger.warn("EmulatorJS save bridge message failed", {
        message: error instanceof Error ? error.message : String(error),
      });
    });
  };
  host.addEventListener("message", listener);
  players.set(gameId, session);
  return () => {
    if (players.get(gameId) === session) players.delete(gameId);
    // The next player loads the game's own save again.
    if (session.conflictId) announceSaves(gameId);
    takeFinalSave(session);
    session.active = false;
    host.removeEventListener("message", listener);
  };
};

const configureEmulatorSaveStorage = (enabled: boolean) => {
  saveStorageEnabled = enabled;
};

const isEmulatorSaveStorageEnabled = (): boolean => saveStorageEnabled;

/** Waits for in-flight player writes and the unmount final save to settle; callers reconcile against disk afterward. */
const waitForPendingEmulatorSave = async (): Promise<void> => {
  const pending: Promise<unknown>[] = [...players.values()].flatMap((session) =>
    session.write ? [session.write] : [],
  );
  if (stateWrite) pending.push(stateWrite);
  if (finalSave) pending.push(finalSave);
  if (pending.length) await Promise.allSettled(pending);
};

export type {
  EmulatorCardFile,
  EmulatorRecentSave,
  EmulatorStopState,
  EmulatorSaveCopy,
  EmulatorSaveRecord,
  EmulatorSaveSource,
  EmulatorSaveSyncEvent,
  EmulatorStateSlot,
  PendingTestSave,
};
export {
  addEmulatorRecentSave,
  announceEmulatorStates,
  continueEmulatorPlace,
  isEmulatorPlaceContinued,
  keepEmulatorPlace,
  prepareEmulatorPlaces,
  readEmulatorEarlierPlace,
  releaseEmulatorPlace,
  deleteEmulatorRecentSave,
  flushEmulatorPlayerSave,
  getRunningSaveId,
  getSavedGameId,
  isEmulatorSaveStorageEnabled,
  listEmulatorRecentSaves,
  readEmulatorRecentSaveTime,
  readEmulatorSavePreview,
  readEmulatorStateSlot,
  readEmulatorStateSlotData,
  readEmulatorStopState,
  registerEmulatorSaveSyncObserver,
  saveEmulatorSram,
  saveEmulatorStateSlot,
  saveEmulatorStopState,
  storeEmulatorSaveCopy,
  setEmulatorRecentSaveLimit,
  deleteEmulatorStateSlot,
  listEmulatorStateSlots,
  markEmulatorStopStateOutdated,
  saveSyncedEmulatorSram,
  loadEmulatorSaveSlots,
  adoptEmulatorSave,
  isPs2MemoryCard,
  readCurrentPs2MemoryCard,
  readStoredPs2MemoryCard,
  stageEmulatorCardFiles,
  PS2_MEMORY_CARD_ID,
  PSP_MEMORY_STICK_ID,
  PSP_SAVEDATA_DIR,
  clearPendingTestSave,
  clearEmulatorSavePreview,
  hasExportableSave,
  copyEmulatorSaveSram,
  undoEmulatorSaveCopy,
  createEmulatorSaveExport,
  configureEmulatorSaveStorage,
  deleteEmulatorSave,
  findSavesOfOtherVersions,
  registerEmulatorSaveBridge,
  importEmulatorSave,
  importEmulatorSavePart,
  importPs2MemoryCard,
  importReplacesStoredData,
  isEmptySram,
  isEmulatorSaveInPlayer,
  keepEmulatorPlaceApart,
  isErasedSaveCard,
  isGameCubeCard,
  listEmulatorSaveSha1s,
  listEmulatorSaves,
  loadDroppedSram,
  parseEmulatorSaveExport,
  readEmulatorSaveJson,
  storeImportedEmulatorSave,
  parseSerializedEmulatorSave,
  readImportBytes,
  readEmulatorSave,
  readPendingTestSave,
  readPendingTestSaves,
  rememberEmulatorGameKey,
  replaceEmulatorSaveSram,
  setEmulatorSavePreview,
  stagePendingTestSave,
  serializeEmulatorSave,
  waitForPendingEmulatorSave,
  writeEmulatorSave,
};
