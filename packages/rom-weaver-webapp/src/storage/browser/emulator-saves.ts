import { EMULATOR_STATE_SLOTS, EMULATOR_STATES_CHANGED_EVENT } from "./emulator-state-slots.ts";
import { bytesEqual } from "../../lib/bytes-equal.ts";
import { createLogger } from "../../lib/logging.ts";

/**
 * The EmulatorJS document bridge sends state and SRAM bytes to this store through save/load callbacks.
 * The store also retains display labels and accepts supported older save exports.
 */

const logger = createLogger("emulator-saves");
const DATABASE_NAME = "rom-weaver-emulator-saves";
const DATABASE_VERSION = 5;
const STORE_NAME = "games";
/** Save-state bytes and thumbnails. They stay out of the game's record, which every SRAM write rewrites. */
const STATE_STORE_NAME = "state-slots";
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
/** What the record keeps about one state slot. `key` names its entry in the state store. */
type EmulatorStateSlotMeta = { slot: number; size: number; savedAt: number; key?: string };

/** A state slot with its bytes, as an export file carries it. Slot 1's bytes are the record's `state`. */
type EmulatorStateSlotData = { slot: number; savedAt: number; state?: Uint8Array; thumbnail?: Uint8Array };

/** One occupied slot, for the player's slot list. */
type EmulatorStateSlot = { slot: number; size: number; savedAt?: number; thumbnail?: Uint8Array };

type StoredStateBlob = { data?: Uint8Array; thumbnail?: Uint8Array };

type EmulatorSaveRecord = {
  gameId: string;
  gameName: string;
  label: string;
  state?: Uint8Array;
  slots?: EmulatorStateSlotMeta[];
  /** Only on a record read from or written to an export file; never stored. */
  slotData?: EmulatorStateSlotData[];
  sram?: Uint8Array;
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
  kind: "ready" | "request-load-sram" | "request-load-state" | "save-sram" | "save-state";
  /** Set by the app's player controls. EmulatorJS's own callbacks leave it out, which means slot 1. */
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
    };
    let settled = false;
    // Without this, a tab holding an older connection open leaves the upgrade
    // blocked and this promise pending forever. Rejecting does not cancel the
    // open, so `onsuccess` still fires once the other tab goes away - close
    // that connection rather than leaking one per blocked attempt.
    request.onblocked = () => {
      settled = true;
      reject(new Error("Emulator save storage is upgrading in another tab. Close the other rom-weaver tabs."));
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
 * RetroArch's own save folder. The file system behind it names its database after the folder and each key after the
 * file's whole path. A game started without an app save loads its file here, named after the game's SHA-1.
 */
const RETROARCH_SAVE_FOLDER = "/data/saves";

const isBuiltinRecord = (databaseName: string, key: IDBValidKey, { gameId, gameName }: EmulatorSaveRecord): boolean => {
  if (databaseName === "EmulatorJS-states") return key === `${gameName}.state`;
  if (typeof key !== "string") return false;
  // This folder holds every game's save, so only a file with this game's exact name may go.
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

const copyRecord = (record: EmulatorSaveRecord): EmulatorSaveRecord => ({
  gameId: record.gameId,
  gameName: record.gameName,
  label: record.label,
  ...(record.state ? { state: copyBytes(record.state) } : {}),
  ...(record.sram ? { sram: copyBytes(record.sram) } : {}),
  ...(record.gameKey ? { gameKey: record.gameKey } : {}),
  ...(record.slots?.length ? { slots: record.slots.map((meta) => ({ ...meta })) } : {}),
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

const slotKeys = (record: EmulatorSaveRecord | undefined): string[] =>
  record?.slots?.flatMap((meta) => (meta.key ? [meta.key] : [])) ?? [];

/** The key of the bytes that one slot holds in the state store, if it holds any there. */
const slotKey = (record: EmulatorSaveRecord | undefined, slot: number): string[] =>
  slotKeys(record && { ...record, slots: record.slots?.filter((meta) => meta.slot === slot) });

/** The slot list after `kind` is written. A state written without a slot drops what slot 1 held about the old one. */
const slotsAfterWrite = (previous: EmulatorSaveRecord | undefined, kind: "sram" | "state") => {
  const replacesState = kind === "state";
  const slots = replacesState ? withSlot(previous?.slots ?? [], 1) : (previous?.slots ?? []);
  return { field: slots.length ? { slots } : {}, replacedKeys: replacesState ? slotKey(previous, 1) : [] };
};

/** The record with a new state in one slot. Slot 1 is the record's `state`. */
const recordWithStateSlot = (
  previous: EmulatorSaveRecord | undefined,
  { gameId, gameName, label, slot }: EmulatorSaveUpdate & { slot: number },
  data: Uint8Array,
  key: string | undefined,
): EmulatorSaveRecord => {
  const savedAt = Date.now();
  return {
    ...previous,
    gameId,
    gameName,
    label,
    ...(slot === 1 ? { state: data } : {}),
    slots: withSlot(previous?.slots ?? [], slot, { slot, size: data.byteLength, savedAt, ...(key ? { key } : {}) }),
    updatedAt: savedAt,
  };
};

const normalizeLabel = (label: unknown, fallback: string): string => {
  if (typeof label !== "string" || !label.trim()) return fallback;
  return label.slice(0, MAX_LABEL_LENGTH);
};

const normalizeRecord = (value: unknown): EmulatorSaveRecord | undefined => {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Partial<EmulatorSaveRecord>;
  if (typeof record.gameId !== "string" || !record.gameId || typeof record.gameName !== "string") return undefined;
  const state = copyBytes(record.state);
  const sram = copyBytes(record.sram);
  const slots = normalizeSlots(record.slots).filter((meta) => meta.slot > 1 || state);
  if (!(state || sram || slots.length)) return undefined;
  return {
    gameId: record.gameId,
    gameName: record.gameName,
    label: normalizeLabel(record.label, record.gameName),
    ...(state ? { state } : {}),
    ...(sram ? { sram } : {}),
    ...(typeof record.gameKey === "string" && record.gameKey ? { gameKey: record.gameKey } : {}),
    ...(slots.length ? { slots } : {}),
    updatedAt: typeof record.updatedAt === "number" ? record.updatedAt : 0,
  };
};

const writeRecord = async (record: EmulatorSaveRecord): Promise<void> => {
  await runTransaction("readwrite", (store) => store.put(copyRecord(record), record.gameId));
};

/** Puts a record that another one displaced under the first free `-conflict` key, so both stay available. */
const storeConflict = (
  store: IDBObjectStore,
  baseId: string,
  record: EmulatorSaveRecord,
  onStored?: (gameId: string) => void,
  index = 0,
): void => {
  const gameId = `${baseId}-conflict${index ? `-${index}` : ""}`;
  const request = store.get(gameId);
  request.onsuccess = () => {
    if (request.result !== undefined) {
      storeConflict(store, baseId, record, onStored, index + 1);
      return;
    }
    store.put(copyRecord({ ...record, gameId }), gameId);
    onStored?.(gameId);
  };
};

/** The first record's states win. The second fills the slots that the first leaves empty. */
const mergeSlots = (kept: EmulatorSaveRecord, other: EmulatorSaveRecord): EmulatorStateSlotMeta[] => {
  const occupied = new Set([...(kept.slots ?? []).map((meta) => meta.slot), ...(kept.state ? [1] : [])]);
  return [...(kept.slots ?? []), ...(other.slots ?? []).filter((meta) => !occupied.has(meta.slot))].sort(
    (left, right) => left.slot - right.slot,
  );
};

/** Runs `operation` in one transaction over the records and the state blobs. */
const runStateTransaction = async (
  operation: (games: IDBObjectStore, states: IDBObjectStore, transaction: IDBTransaction) => void,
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
      transaction = database.transaction([STORE_NAME, STATE_STORE_NAME], "readwrite");
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onerror = () => {
        failure ||= transaction.error || undefined;
      };
      transaction.onabort = fail;
      operation(transaction.objectStore(STORE_NAME), transaction.objectStore(STATE_STORE_NAME), transaction);
    } catch (error) {
      database.close();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
};

/** Deletes the blobs no record names any more. A conflicting copy shares its blobs with the record it copied. */
const deleteUnreferencedStates = (games: IDBObjectStore, states: IDBObjectStore, keys: readonly string[]) => {
  if (!keys.length) return;
  const request = games.getAll();
  request.onsuccess = () => {
    const used = new Set((request.result as unknown[]).flatMap((value) => slotKeys(normalizeRecord(value))));
    for (const key of keys) if (!used.has(key)) states.delete(key);
  };
};

const releaseStateBlobs = async (keys: readonly string[]): Promise<void> => {
  if (keys.length) await runStateTransaction((games, states) => deleteUnreferencedStates(games, states, keys));
};

const createStateKey = (gameId: string, slot: number) =>
  `${gameId}/${slot}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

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
 * Moves a disc's earlier save from an ID of its own to the ID that every format of the disc shares, and returns
 * the ID to use. `ownIds` MUST be IDs that have a save. With several, or when another format already has a save
 * under `sharedId`, nothing moves and the first own ID stays in use, so no save replaces another.
 */
const adoptEmulatorSave = async (sharedId: string, ownIds: readonly string[]): Promise<string> => {
  const [ownId] = ownIds;
  if (!ownId) return sharedId;
  if (ownIds.length > 1) return ownId;
  // Also brings an even older `.chd` record to this ID.
  if (!(await readEmulatorSave(ownId))) return sharedId;
  let moved = false;
  await runTransaction("readwrite", (store) => {
    const shared = store.getKey(sharedId);
    shared.onsuccess = () => {
      if (shared.result !== undefined) return;
      const own = store.get(ownId);
      own.onsuccess = () => {
        const record = normalizeRecord(own.result);
        if (!record) return;
        store.put(copyRecord({ ...record, gameId: sharedId, gameName: sharedId }), sharedId);
        store.delete(ownId);
        moved = true;
      };
    };
  });
  logger.debug(moved ? "moved an emulator save to its shared ID" : "kept a separate emulator save", {
    ownId,
    sharedId,
  });
  return moved ? sharedId : ownId;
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

/** SRAM that no game has saved to: blank memory, or a PlayStation memory card that holds no save. */
const isEmptySram = (sram: Uint8Array): boolean => {
  if (isBlankSram(sram)) return true;
  if (sram.byteLength !== PSX_CARD_BYTES || sram[0] !== 0x4d || sram[1] !== 0x43) return false;
  // The first block is a directory with one frame for each block after it.
  return Array.from({ length: PSX_CARD_BLOCKS }, (_, block) => sram[(block + 1) * PSX_CARD_FRAME_BYTES]).every(
    (state) => state !== PSX_CARD_FIRST_BLOCK_USED,
  );
};

type EmulatorSaveSource = Pick<EmulatorSaveRecord, "gameId" | "label" | "updatedAt">;

/**
 * The in-game saves of other versions of a game, newest first, or none when the game has a save of its own.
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
  return (await listEmulatorSaves())
    .filter(
      (record) =>
        record.gameId !== gameId &&
        /^[a-f0-9]{40}$/.test(record.gameId) &&
        (record.gameId === sourceId || (gameKey !== undefined && record.gameKey === gameKey)) &&
        record.sram &&
        !isEmptySram(record.sram),
    )
    .map((record) => ({ gameId: record.gameId, label: record.label, updatedAt: record.updatedAt }));
};

/** What [undoEmulatorSaveCopy] needs to put back the save that a copy took the place of. */
type EmulatorSaveCopy = {
  gameId: string;
  sram: Uint8Array;
  previous?: EmulatorSaveRecord;
};

/**
 * Copies the in-game save of one ROM to another. The source stays as it is, and its save state is not copied,
 * because a state holds the memory of the exact ROM that made it. `exists` means that the target has a save of its
 * own, which only `replace` overwrites. One transaction decides and writes, so no save arrives in between.
 */
const copyEmulatorSaveSram = async (
  copy: { from: string; label: string; to: string },
  { replace = false }: { replace?: boolean } = {},
): Promise<EmulatorSaveCopy | "exists"> => {
  const { from, label, to } = copy;
  let outcome: EmulatorSaveCopy | "exists" | undefined;
  await runTransaction("readwrite", (store) => {
    const source = store.get(from);
    source.onsuccess = () => {
      const sram = normalizeRecord(source.result)?.sram;
      if (!sram) return;
      const target = store.get(to);
      target.onsuccess = () => {
        const previous = normalizeRecord(target.result);
        if (!replace && previous?.sram && !isEmptySram(previous.sram)) {
          outcome = "exists";
          return;
        }
        const next = { ...previous, gameId: to, gameName: to, label, sram, ...gameKeyField(to, previous) };
        store.put(copyRecord({ ...next, updatedAt: Date.now() }), to);
        outcome = { gameId: to, previous, sram };
      };
    };
  });
  if (!outcome) throw new Error("The save to copy no longer exists.");
  const copied = outcome !== "exists";
  if (copied) {
    undoneCopies.delete(to);
    clearEmulatorSavePreview(to);
  }
  logger.debug("copied SRAM from another version of the game", { copied, from, replace, to });
  return outcome;
};

/** The record from before a copy, with the save states that the game has now, or none when nothing is left. */
const withoutSaveCopy = (
  current: EmulatorSaveRecord | undefined,
  previous: EmulatorSaveRecord | undefined,
): EmulatorSaveRecord | undefined => {
  const state = current?.state;
  const slots = current?.slots;
  if (previous?.sram) return { ...previous, state, slots };
  return current && (state || slots?.length) ? { ...current, sram: undefined } : undefined;
};

/**
 * Puts back the in-game save from before a copy, or none when there was none. Progress that the game stored since
 * the copy stays as a conflicting copy. The caller MUST restart the game, because its player still holds the copy.
 */
const undoEmulatorSaveCopy = async ({ gameId, previous, sram }: EmulatorSaveCopy): Promise<void> => {
  await runTransaction("readwrite", (store) => {
    const request = store.get(gameId);
    request.onsuccess = () => {
      const current = normalizeRecord(request.result);
      if (current?.sram && !isEmptySram(current.sram) && !bytesEqual(current.sram, sram)) {
        storeConflict(store, gameId, {
          ...current,
          gameName: `${gameId}-conflict`,
          label: `${current.label} (conflicting copy)`,
        });
      }
      const restored = withoutSaveCopy(current, previous);
      if (restored) store.put(copyRecord(restored), gameId);
      else store.delete(gameId);
    };
  });
  undoneCopies.add(gameId);
  clearEmulatorSavePreview(gameId);
  logger.debug("undid an SRAM copy", { gameId, restored: !!previous?.sram });
};

type UpdatePartResult = { record: EmulatorSaveRecord; written: boolean };

const toError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/** The names of a record about to be written. An import keeps those that the save already has. */
const saveNames = (update: EmulatorSaveUpdate, previous: EmulatorSaveRecord | undefined, preserveMetadata: boolean) => {
  const { gameName, label } = preserveMetadata && previous ? previous : update;
  return { gameName, label };
};

/** `keepExisting` leaves a part that is already stored alone, decided inside the writing transaction. */
const updatePartResult = async (
  kind: EmulatorSavePart,
  update: EmulatorSaveUpdate,
  { keepExisting = false, preserveMetadata = false }: { keepExisting?: boolean; preserveMetadata?: boolean } = {},
): Promise<UpdatePartResult> => {
  await readEmulatorSave(update.gameId);
  const database = await openDatabase();
  let replacedKeys: string[] = [];
  const result = await new Promise<UpdatePartResult>((resolve, reject) => {
    let transaction: IDBTransaction;
    let next: EmulatorSaveRecord | undefined;
    let written = false;
    let failure: Error | undefined;
    try {
      transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(update.gameId);
      request.onerror = () => {
        failure = requestError(request);
      };
      request.onsuccess = () => {
        try {
          const previous = normalizeRecord(request.result);
          if (keepExisting && previous?.[kind]) {
            next = previous;
            return;
          }
          written = true;
          const stateSlots = slotsAfterWrite(previous, kind);
          replacedKeys = stateSlots.replacedKeys;
          next = {
            gameId: update.gameId,
            ...saveNames(update, previous, preserveMetadata),
            ...(previous?.state ? { state: previous.state } : {}),
            ...(previous?.sram ? { sram: previous.sram } : {}),
            ...stateSlots.field,
            [kind]: copyBytes(update.data),
            ...gameKeyField(update.gameId, previous),
            updatedAt: Date.now(),
          };
          store.put(copyRecord(next), update.gameId);
        } catch (error) {
          failure = toError(error);
          transaction.abort();
        }
      };
    } catch (error) {
      database.close();
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    transaction.onerror = () => {
      failure ||= transaction.error || new Error("Emulator save transaction failed.");
    };
    transaction.onabort = () => {
      database.close();
      reject(failure || transaction.error || new Error("Emulator save transaction was aborted."));
    };
    transaction.oncomplete = () => {
      database.close();
      if (!next) {
        reject(new Error("Emulator save transaction completed without a record."));
        return;
      }
      resolve({ record: copyRecord(next), written });
    };
  });
  await releaseStateBlobs(replacedKeys).catch(warnStateCleanup);
  return result;
};

const warnStateCleanup = (error: unknown) =>
  logger.warn("could not delete a replaced save state", {
    message: error instanceof Error ? error.message : String(error),
  });

const updatePart = async (
  kind: EmulatorSavePart,
  update: EmulatorSaveUpdate,
  options?: { preserveMetadata?: boolean },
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

const deleteEmulatorSave = async (gameId: string): Promise<void> => {
  const previous = await readEmulatorSave(gameId);
  await runTransaction("readwrite", (store) => store.delete(gameId));
  await releaseStateBlobs(slotKeys(previous)).catch(warnStateCleanup);
  if (previous) {
    await deleteBuiltinRecords(previous).catch((error) => {
      logger.warn("EmulatorJS built-in save cleanup failed", {
        message: error instanceof Error ? error.message : String(error),
      });
    });
  }
};

const saveEmulatorState = (update: EmulatorSaveUpdate) => updatePart("state", update);

/** Stores one slot with its time and thumbnail. Slot 1 is the record's `state`. */
const saveEmulatorStateSlot = async (
  update: EmulatorSaveUpdate & { slot: number; thumbnail?: Uint8Array },
): Promise<void> => {
  const { gameId, slot } = update;
  if (!isStateSlot(slot)) throw new Error("The save-state slot is not supported.");
  const data = copyBytes(update.data);
  if (!data) throw new Error("The save state has no data.");
  const thumbnail = copyBytes(update.thumbnail);
  await readEmulatorSave(gameId);
  await runStateTransaction((games, states) => {
    const request = games.get(gameId);
    request.onsuccess = () => {
      const previous = normalizeRecord(request.result);
      // Slot 1's bytes are the record's own, so its entry in the state store holds only a thumbnail.
      const blob = { ...(slot > 1 ? { data } : {}), ...(thumbnail ? { thumbnail } : {}) };
      const key = slot > 1 || thumbnail ? createStateKey(gameId, slot) : undefined;
      if (key) states.put(blob, key);
      games.put(copyRecord(recordWithStateSlot(previous, update, data, key)), gameId);
      deleteUnreferencedStates(games, states, slotKey(previous, slot));
    };
  });
};

const readStateBlob = async (key: string | undefined): Promise<StoredStateBlob | undefined> =>
  key ? readTransaction<StoredStateBlob>((store) => store.get(key), STATE_STORE_NAME) : undefined;

/** The occupied slots of a game, in slot order. */
const listEmulatorStateSlots = async (gameId: string): Promise<EmulatorStateSlot[]> => {
  const record = await readEmulatorSave(gameId);
  if (!record) return [];
  const slots: EmulatorStateSlot[] = [];
  for (let slot = 1; slot <= EMULATOR_STATE_SLOTS; slot += 1) {
    const meta = record.slots?.find((entry) => entry.slot === slot);
    if (slot === 1 ? !record.state : !meta) continue;
    const thumbnail = copyBytes((await readStateBlob(meta?.key))?.thumbnail);
    slots.push({
      slot,
      size: slot === 1 ? (record.state?.byteLength ?? 0) : (meta?.size ?? 0),
      ...(meta?.savedAt ? { savedAt: meta.savedAt } : {}),
      ...(thumbnail ? { thumbnail } : {}),
    });
  }
  return slots;
};

const readEmulatorStateSlot = async (gameId: string, slot: number): Promise<Uint8Array | undefined> => {
  const record = await readEmulatorSave(gameId);
  if (slot === 1) return record?.state;
  return copyBytes((await readStateBlob(record?.slots?.find((meta) => meta.slot === slot)?.key))?.data);
};

/** Removes one slot. A game left with no save at all leaves the list. */
const deleteEmulatorStateSlot = async (gameId: string, slot: number): Promise<void> => {
  await readEmulatorSave(gameId);
  await runStateTransaction((games, states) => {
    const request = games.get(gameId);
    request.onsuccess = () => {
      const previous = normalizeRecord(request.result);
      if (!previous) return;
      const removed = previous.slots?.find((meta) => meta.slot === slot)?.key;
      const next = { ...previous, slots: withSlot(previous.slots ?? [], slot) };
      if (slot === 1) delete next.state;
      if (next.state || next.sram || next.slots.length) games.put(copyRecord(next), gameId);
      else games.delete(gameId);
      deleteUnreferencedStates(games, states, removed ? [removed] : []);
    };
  });
};

/** Adds the state bytes an export file needs. A record with no state past slot 1 is returned unchanged. */
const loadEmulatorSaveSlots = async (record: EmulatorSaveRecord): Promise<EmulatorSaveRecord> => {
  if (!record.slots?.some((meta) => meta.slot > 1)) return record;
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

const replaceEmulatorSaveSram = async (
  gameId: string,
  data: Uint8Array,
  expected?: Uint8Array,
): Promise<EmulatorSaveRecord> => {
  await readEmulatorSave(gameId);
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(gameId);
    let next: EmulatorSaveRecord | undefined;
    let failure: Error | undefined;
    request.onerror = () => {
      failure = requestError(request);
      transaction.abort();
    };
    request.onsuccess = () => {
      const previous = normalizeRecord(request.result);
      if (!previous) {
        failure = new Error("The selected emulator save no longer exists.");
        transaction.abort();
        return;
      }
      if (expected && !(previous.sram && bytesEqual(previous.sram, expected))) {
        failure = new Error("The stored SRAM changed. Open it again before you replace it.");
        transaction.abort();
        return;
      }
      next = {
        ...previous,
        sram: copyBytes(data),
        updatedAt: Date.now(),
      };
      store.put(copyRecord(next), gameId);
    };
    transaction.oncomplete = () => {
      database.close();
      if (next) resolve(copyRecord(next));
      else reject(new Error("The emulator SRAM replacement did not create a record."));
    };
    transaction.onerror = () => {
      database.close();
      reject(failure || transaction.error || new Error("Emulator save transaction failed."));
    };
    transaction.onabort = () => {
      database.close();
      reject(failure || transaction.error || new Error("Emulator save transaction was aborted."));
    };
  });
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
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

const parseSerializedEmulatorSave = (serialized: string): EmulatorSaveRecord => {
  let value: Partial<SerializedEmulatorSave>;
  try {
    value = JSON.parse(serialized) as Partial<SerializedEmulatorSave>;
  } catch (error) {
    throw new Error("The selected file is not valid JSON.", { cause: error });
  }
  if (
    value.format !== SAVE_FORMAT ||
    typeof value.version !== "number" ||
    !SUPPORTED_SAVE_FORMAT_VERSIONS.includes(value.version) ||
    typeof value.gameId !== "string" ||
    !value.gameId ||
    typeof value.gameName !== "string"
  ) {
    throw new Error("The selected file is not a rom-weaver EmulatorJS save.");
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
    label: normalizeLabel(value.label, value.gameName),
    ...(state ? { state } : {}),
    ...(sram ? { sram } : {}),
    ...(slotData ? { slotData } : {}),
    updatedAt: Date.now(),
  };
};

/** A conflicting copy exports as its game's own save by default, so importing that file puts it to use. */
const createEmulatorSaveExport = (
  record: EmulatorSaveRecord,
  gameId = record.gameId.replace(/(\.chd)?-conflict(-\d+)?$/, ""),
): { blob: Blob; fileName: string } => {
  const gameName = gameId === record.gameId ? record.gameName : gameId;
  const safeName = record.label.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "");
  const blob = new Blob([serializeEmulatorSave({ ...record, gameId, gameName })], { type: "application/json" });
  // An import refuses a larger file, so an export of one would be a backup that cannot be restored.
  if (record.slotData?.length && blob.size > MAX_IMPORT_BYTES) {
    throw new Error("This game's save states are too large for one backup file. Delete some slots first.");
  }
  return {
    blob,
    fileName: `${safeName || "emulator-save"}.rw-emulator-save.json`,
  };
};

const parseEmulatorSaveFile = async (file: Blob): Promise<EmulatorSaveRecord> => {
  if (file.size > MAX_IMPORT_BYTES) throw new Error("The EmulatorJS save file is too large.");
  return parseSerializedEmulatorSave(await file.text());
};

/** Replaces a game's record. A file with no slot list leaves the states in slots 2 and up alone. */
const writeEmulatorSave = async (record: EmulatorSaveRecord): Promise<void> => {
  const { slotData } = record;
  if (slotData) {
    await writeSlottedSave(record, slotData);
    return;
  }
  const normalized = normalizeRecord(record);
  if (!normalized) throw new Error("The EmulatorJS save record is incomplete.");
  const current = normalizeRecord(await readTransaction<unknown>((store) => store.get(normalized.gameId)));
  const kept = current?.slots?.filter((meta) => meta.slot > 1) ?? [];
  const slots = [...(normalized.slots?.filter((meta) => meta.slot === 1) ?? []), ...kept];
  await writeRecord({ ...normalized, slots, updatedAt: Date.now() });
  const written = new Set(slotKeys({ ...normalized, slots }));
  await releaseStateBlobs(slotKeys(current).filter((key) => !written.has(key))).catch(warnStateCleanup);
};

const writeSlottedSave = async (record: EmulatorSaveRecord, slotData: EmulatorStateSlotData[]): Promise<void> => {
  const { gameId, gameName, label } = record;
  const blobs: [string, StoredStateBlob][] = [];
  const slots = slotData.flatMap((entry): EmulatorStateSlotMeta[] => {
    const size = entry.slot === 1 ? record.state?.byteLength : entry.state?.byteLength;
    if (size === undefined) return [];
    const blob: StoredStateBlob = {
      ...(entry.slot > 1 ? { data: copyBytes(entry.state) } : {}),
      ...(entry.thumbnail ? { thumbnail: copyBytes(entry.thumbnail) } : {}),
    };
    const key = blob.data || blob.thumbnail ? createStateKey(gameId, entry.slot) : undefined;
    if (key) blobs.push([key, blob]);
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
  await runStateTransaction((games, states) => {
    const request = games.get(gameId);
    request.onsuccess = () => {
      const replaced = slotKeys(normalizeRecord(request.result));
      for (const [key, blob] of blobs) states.put(blob, key);
      games.put(copyRecord(next), gameId);
      deleteUnreferencedStates(games, states, replaced);
    };
  });
};

const importEmulatorSave = async (file: Blob): Promise<EmulatorSaveRecord> => {
  const record = await parseEmulatorSaveFile(file);
  if (record.gameId === PS2_MEMORY_CARD_ID && record.sram) assertPs2MemoryCard(record.sram);
  await writeEmulatorSave(record);
  return record;
};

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

const validateImportSize = (size: number): void => {
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error("The uploaded emulator save is empty.");
  if (size > MAX_IMPORT_BYTES) throw new Error("The uploaded emulator save is too large.");
};

const readImportBytes = async (value: unknown): Promise<Uint8Array> => {
  const size = getImportSize(value);
  if (size === undefined) throw new Error("The uploaded emulator save is not valid byte data.");
  validateImportSize(size);

  if (isBlobLike(value)) {
    const bytes = copyBytes(await value.arrayBuffer());
    if (!bytes) throw new Error("The uploaded emulator save is not valid byte data.");
    validateImportSize(bytes.byteLength);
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
  const bytes = await readImportBytes(data);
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
    return record;
  }
  return updatePart(
    part,
    {
      data: bytes,
      gameId,
      gameName: gameId,
      label: IMPORTED_SAVE_LABEL,
    },
    { preserveMetadata: true },
  );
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
        { keepExisting: true },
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
};

type EmulatorSaveSession = {
  frame: HTMLIFrameElement;
  source: Window;
  gameId: string;
  origin: string;
  active: boolean;
  events: EmulatorSaveBridgeEvents;
  /**
   * The stored SRAM as this player last read or wrote it. Unset while it plays a save that is not stored, and
   * empty when the stored save was not read, which keeps this player's saves off it.
   */
  stored?: { sram?: Uint8Array };
  /** Where this player's saves go once something else has changed the game's stored save. */
  conflictId?: string;
  /** The player's latest write, which can still be running when the player is removed. */
  write?: Promise<boolean>;
};

/** Settles once the save of the last removed player is stored. A new player MUST NOT read its save before that. */
let finalSave: Promise<void> | undefined;

const isCurrentSession = (session: EmulatorSaveSession) =>
  session.active && session.frame.isConnected && session.frame.contentWindow === session.source;

const postToSession = (session: EmulatorSaveSession, message: unknown) => {
  if (!isCurrentSession(session)) return;
  // Opaque sandbox origins cannot be named as a postMessage target. The exact
  // registered iframe window remains the authority in that case.
  session.source.postMessage(message, session.origin === "null" ? "*" : session.origin);
};

/** WebKit can lose its database connection, and only the next open makes a new one, so a failed read is retried. */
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
 * Moves a stored card of the wrong size off the shared card's key, so it stays for export and the next card can be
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
      storeConflict(store, PS2_MEMORY_CARD_ID, aside, () => store.delete(PS2_MEMORY_CARD_ID));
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

/** Drops what the session holds as stored when the save it is about to load is not the stored one. */
const resetUnstoredSession = (session: EmulatorSaveSession) => {
  if (savePreviews.has(session.gameId)) session.stored = undefined;
  // Save storage can be turned on while the game runs, and the game does not hold the save stored before that.
  else if (!saveStorageEnabled) session.stored = {};
};

const isMessageFromSession = (
  event: MessageEvent<unknown>,
  session: EmulatorSaveSession,
): event is MessageEvent<EmulatorSaveMessage> => {
  if (!isCurrentSession(session) || event.source !== session.source || event.origin !== session.origin) return false;
  return isSaveMessage(event.data) && event.data.gameId === session.gameId;
};

/** What a player asked to load: its SRAM, the state it last stored, or the state in one of the later slots. */
const readRequestedPart = async (
  kind: "load-sram" | "load-state",
  record: EmulatorSaveRecord | undefined,
  gameId: string,
  slot = 1,
) => {
  if (kind === "load-sram") return record?.sram;
  return slot > 1 ? readEmulatorStateSlot(gameId, slot) : record?.state;
};

const answerSaveRequest = async (session: EmulatorSaveSession, kind: "load-sram" | "load-state", slot?: number) => {
  const { gameId } = session;
  const reply = (data: Uint8Array | null) =>
    postToSession(session, { data, gameId, kind, source: MESSAGE_SOURCE, ...(slot ? { slot } : {}) });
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
  if (session.write) await Promise.allSettled([session.write]);
  let record: EmulatorSaveRecord | undefined;
  try {
    record = await readPlayerSave(gameId);
  } catch (error) {
    // A player that already holds a save keeps it.
    if (kind === "load-state" || session.stored) throw error;
    reportFailedRead(session, error);
    session.stored = {};
    reply(null);
    return;
  }
  if (kind === "load-sram") {
    session.stored = { sram: record?.sram };
    session.conflictId = undefined;
    undoneCopies.delete(gameId);
  }
  reply(copyBytes(await readRequestedPart(kind, record, gameId, slot)) ?? null);
};

const createSramUpdate = ({ gameId, gameLabel, gameName }: EmulatorSaveMessage, data: Uint8Array) => {
  const isPs2Card = gameId === PS2_MEMORY_CARD_ID;
  if (isPs2Card) assertPs2MemoryCard(data);
  const name = gameName || gameId;
  return { data, gameId, gameName: name, label: isPs2Card ? PS2_MEMORY_CARD_LABEL : gameLabel || name };
};

const isSameSram = (sram: Uint8Array, other: Uint8Array | undefined) => !!other && bytesEqual(sram, other);

/** Where a player's SRAM goes, given what storage holds now and what the player last read or wrote. */
const choosePlayerSramTarget = (
  data: Uint8Array,
  { current, isUndone, loaded }: { current?: Uint8Array; isUndone: boolean; loaded?: Uint8Array },
): "conflict" | "none" | "save" => {
  const hasProgress = !isSameSram(data, loaded);
  const canStore = current ? isBlankSram(current) || isSameSram(current, loaded) : hasProgress;
  if (canStore && !isUndone) return "save";
  // Without progress of its own, this player has nothing to keep.
  if (!hasProgress || isEmptySram(data) || isSameSram(data, current)) return "none";
  return "conflict";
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
  const copy = { ...own, gameName: `${gameId}-conflict`, label: `${update.label} (conflicting copy)` };
  const saveId = conflictId ?? gameId;
  // A player that still holds an undone copy MUST NOT bring it back.
  const isUndone = !conflictId && undoneCopies.has(gameId);
  let nextConflictId = conflictId;
  await runTransaction("readwrite", (store) => {
    const request = store.get(saveId);
    request.onsuccess = () => {
      const previous = normalizeRecord(request.result);
      const target = choosePlayerSramTarget(data, { current: previous?.sram, isUndone, loaded: stored.sram });
      if (target === "none") return;
      if (target === "save") {
        store.put(copyRecord({ ...previous, ...(conflictId ? copy : own), gameId: saveId }), saveId);
        return;
      }
      // An import replaces a whole record, so the copy carries the save state for when it is put to use.
      storeConflict(store, gameId, { ...previous, ...copy }, (storedId) => {
        nextConflictId = storedId;
      });
    };
  });
  if (nextConflictId !== conflictId) {
    logger.warn("the stored save changed while its game ran; kept the game's save as a conflicting copy", {
      conflictId: nextConflictId,
      gameId,
    });
  }
  session.conflictId = nextConflictId;
  session.stored = { sram: data };
};

const storePlayerState = async (message: EmulatorSaveMessage, data: Uint8Array, session: EmulatorSaveSession) => {
  const { gameId, slot } = message;
  const gameName = message.gameName || gameId;
  const update = { data, gameId, gameName, label: message.gameLabel || gameName };
  let ok = false;
  try {
    if (slot === undefined) await saveEmulatorState(update);
    else await saveEmulatorStateSlot({ ...update, slot, thumbnail: copyBytes(message.thumbnail as Uint8Array) });
    ok = true;
  } finally {
    const host = session.frame.ownerDocument.defaultView;
    host?.dispatchEvent(new CustomEvent(EMULATOR_STATES_CHANGED_EVENT, { detail: { gameId, ok, slot: slot ?? 1 } }));
  }
};

/** Resolves to false for a save that is not meant to be stored. */
const storePlayerSave = async (message: EmulatorSaveMessage, session: EmulatorSaveSession): Promise<boolean> => {
  const data = copyBytes(message.data);
  if (!(saveStorageEnabled && data)) return false;
  const { gameId } = message;
  // A preview is a test of a save, so the game's writes MUST NOT replace the stored one.
  const isPreview = savePreviews.has(gameId);
  // Each write compares the stored save with the one before it.
  await Promise.allSettled([session.write]);
  if (message.kind === "save-state") {
    await storePlayerState(message, data, session);
    return true;
  }
  if (isPreview) return false;
  await storePlayerSram(message, data, session);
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
 * Takes the save from a player whose frame is about to be removed, because the player writes it only every five
 * minutes. This is a direct call: the frame is gone before the reply to a posted message could arrive.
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

const handleSaveMessage = async (event: MessageEvent<unknown>, session: EmulatorSaveSession) => {
  if (!isMessageFromSession(event, session)) return;
  const { kind } = event.data;
  if (kind === "save-state" || kind === "save-sram") {
    session.write = storePlayerSave(event.data, session);
    await reportWrite(session, kind, session.write);
  }
  if (kind === "request-load-sram") await answerSaveRequest(session, "load-sram");
  if (kind === "request-load-state") {
    await answerSaveRequest(session, "load-state", isStateSlot(event.data.slot) ? event.data.slot : undefined);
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
  return () => {
    takeFinalSave(session);
    session.active = false;
    host.removeEventListener("message", listener);
  };
};

const configureEmulatorSaveStorage = (enabled: boolean) => {
  saveStorageEnabled = enabled;
};

export type {
  EmulatorCardFile,
  EmulatorSaveCopy,
  EmulatorSaveRecord,
  EmulatorSaveSource,
  EmulatorStateSlot,
  PendingTestSave,
};
export {
  deleteEmulatorStateSlot,
  listEmulatorStateSlots,
  loadEmulatorSaveSlots,
  adoptEmulatorSave,
  isPs2MemoryCard,
  readCurrentPs2MemoryCard,
  readStoredPs2MemoryCard,
  stageEmulatorCardFiles,
  PS2_MEMORY_CARD_ID,
  clearPendingTestSave,
  clearEmulatorSavePreview,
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
  listEmulatorSaveSha1s,
  listEmulatorSaves,
  loadDroppedSram,
  parseEmulatorSaveFile,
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
  writeEmulatorSave,
};
