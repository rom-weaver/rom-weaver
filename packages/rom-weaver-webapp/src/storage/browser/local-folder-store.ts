import { createLogger } from "../../lib/logging.ts";
import { trackFilePicker } from "../../webapp/file-picker-state.ts";
import {
  isLocalFolderSupported,
  type DirectoryPickerWindow,
  type LocalFolderDirectoryHandle,
  type LocalFolderPermissionMode,
  type LocalFolderPermissionState,
} from "./local-folder-support.ts";

const DATABASE_NAME = "rom-weaver-local-folder";
const DATABASE_VERSION = 1;
const MOUNT_STORE_NAME = "mount";
const MOUNT_KEY = "default";
const SYNC_META_STORE_NAME = "sync-meta";
const LOCK_NAME = "rom-weaver-local-folder";
const LOCAL_FOLDER_CHANGED_EVENT = "rom-weaver-local-folder-changed";

const logger = createLogger("local-folder-store");

type LocalFolderMountRecord = {
  version: 1;
  romsHandle: FileSystemDirectoryHandle;
  romsFolderName: string;
  savesHandle?: FileSystemDirectoryHandle;
  savesFolderName?: string;
  savesSyncEnabled: boolean;
  updatedAt: number;
};

type LocalFolderMountStatus =
  | { kind: "none" }
  | { kind: "unreadable" }
  | {
      kind: "mounted";
      mount: LocalFolderMountRecord;
      romsPermission: LocalFolderPermissionState;
      savesPermission: LocalFolderPermissionState | null;
    };

type LocalFolderFileCursor = {
  fileName: string;
  sha256: string;
  size: number;
  lastModified: number;
  syncedAt: number;
  conflictFileName?: string;
  conflictSha256?: string;
  /** The browser slot was deleted, and the disk file has not been removed yet. */
  deletedInBrowser?: boolean;
};

type LocalFolderSyncMeta = {
  version: 1;
  saveId: string;
  romRelativePath: string;
  saveBasePath: string;
  syncSram: boolean;
  sram?: LocalFolderFileCursor;
  slots?: Partial<Record<number, LocalFolderFileCursor>>;
  updatedAt: number;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));

const isDirectoryHandle = (value: unknown): value is FileSystemDirectoryHandle =>
  isRecord(value) && value.kind === "directory" && typeof value.name === "string";

const isOptionalDirectoryHandle = (value: unknown): boolean => value === undefined || isDirectoryHandle(value);
const isOptionalString = (value: unknown): boolean => value === undefined || typeof value === "string";

const isReadableMountRecord = (value: unknown): value is LocalFolderMountRecord => {
  if (!isRecord(value) || value.version !== 1) return false;
  if (!isDirectoryHandle(value.romsHandle)) return false;
  if (typeof value.romsFolderName !== "string" || value.romsFolderName.length === 0) return false;
  if (typeof value.savesSyncEnabled !== "boolean" || typeof value.updatedAt !== "number") return false;
  return isOptionalDirectoryHandle(value.savesHandle) && isOptionalString(value.savesFolderName);
};

const isFileCursor = (value: unknown): value is LocalFolderFileCursor => {
  if (!isRecord(value)) return false;
  if (typeof value.fileName !== "string" || typeof value.sha256 !== "string") return false;
  return typeof value.size === "number" && typeof value.lastModified === "number" && typeof value.syncedAt === "number";
};

const normalizeSlotCursors = (value: unknown): Partial<Record<number, LocalFolderFileCursor>> | undefined => {
  if (!isRecord(value)) return undefined;
  const slots: Partial<Record<number, LocalFolderFileCursor>> = {};
  let hasSlot = false;
  for (const [key, cursor] of Object.entries(value)) {
    const slot = Number(key);
    if (Number.isInteger(slot) && slot >= 1 && slot <= 9 && isFileCursor(cursor)) {
      slots[slot] = { ...cursor };
      hasSlot = true;
    }
  }
  return hasSlot ? slots : undefined;
};

const isReadableSyncMeta = (value: unknown): value is LocalFolderSyncMeta => {
  if (!isRecord(value) || value.version !== 1) return false;
  if (typeof value.saveId !== "string" || value.saveId.length === 0) return false;
  if (typeof value.romRelativePath !== "string") return false;
  if (typeof value.saveBasePath !== "string" || value.saveBasePath.length === 0) return false;
  if (typeof value.syncSram !== "boolean" || typeof value.updatedAt !== "number") return false;
  return value.sram === undefined || isFileCursor(value.sram);
};

const copySyncMeta = (meta: LocalFolderSyncMeta): LocalFolderSyncMeta => ({
  version: 1,
  saveId: meta.saveId,
  romRelativePath: meta.romRelativePath,
  saveBasePath: meta.saveBasePath,
  syncSram: meta.syncSram,
  ...(meta.sram ? { sram: { ...meta.sram } } : {}),
  ...(normalizeSlotCursors(meta.slots) ? { slots: normalizeSlotCursors(meta.slots) } : {}),
  updatedAt: meta.updatedAt,
});

const openDatabase = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Local folder storage is unavailable in this browser."));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    let blocked = false;
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(MOUNT_STORE_NAME)) {
        request.result.createObjectStore(MOUNT_STORE_NAME);
      }
      if (!request.result.objectStoreNames.contains(SYNC_META_STORE_NAME)) {
        request.result.createObjectStore(SYNC_META_STORE_NAME);
      }
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Local folder storage is upgrading. Close other rom-weaver tabs and try again."));
    };
    request.onerror = () => reject(request.error || new Error("Local folder storage is unavailable."));
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      if (blocked) database.close();
      else resolve(database);
    };
  });

const runStores = async <T>(
  storeNames: readonly string[],
  mode: IDBTransactionMode,
  action: (tx: IDBTransaction) => Promise<T> | IDBRequest<T> | T,
): Promise<T> => {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = database.transaction([...storeNames], mode);
      let output: T;
      let hasRequest = false;
      let request: IDBRequest<T> | undefined;
      try {
        const result = action(tx);
        if (result && typeof result === "object" && "onsuccess" in result) {
          hasRequest = true;
          request = result as IDBRequest<T>;
        } else {
          output = result as T;
        }
      } catch (error) {
        tx.abort();
        reject(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      tx.oncomplete = () => resolve(hasRequest && request ? request.result : output);
      tx.onerror = tx.onabort = () => reject(tx.error || request?.error || new Error("Local folder storage failed."));
    });
  } finally {
    database.close();
  }
};

const withLocalFolderLock = <T>(action: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (!globalThis.navigator?.locks) {
    return Promise.reject(new Error("Local folder storage requires browser Web Locks."));
  }
  return navigator.locks.request(LOCK_NAME, { signal }, action);
};

const announceLocalFolderChanged = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(LOCAL_FOLDER_CHANGED_EVENT));
};

const isSameDirectoryHandle = async (
  left: FileSystemDirectoryHandle,
  right: FileSystemDirectoryHandle,
): Promise<boolean> => {
  try {
    return await left.isSameEntry(right);
  } catch (error) {
    logger.debug("could not compare directory handles", { error: String(error) });
    return false;
  }
};

const isDirectoryInside = async (
  parent: FileSystemDirectoryHandle,
  child: FileSystemDirectoryHandle,
): Promise<boolean> => {
  try {
    return (await parent.resolve(child)) !== null;
  } catch (error) {
    logger.debug("could not resolve directory relationship", { error: String(error) });
    return false;
  }
};

/** Checks handle permission without prompting, so it is safe to call outside user gestures. */
const queryHandlePermission = async (
  handle: FileSystemDirectoryHandle,
  mode: LocalFolderPermissionMode,
): Promise<LocalFolderPermissionState> => {
  const query = (handle as LocalFolderDirectoryHandle).queryPermission;
  if (typeof query !== "function") return "granted";
  try {
    return await query.call(handle, { mode });
  } catch (error) {
    logger.debug("permission query failed", { error: String(error), mode, name: handle.name });
    return "denied";
  }
};

/** Prompts for handle permission; callers MUST invoke this from a user gesture. */
const requestHandlePermission = async (
  handle: FileSystemDirectoryHandle,
  mode: LocalFolderPermissionMode,
): Promise<LocalFolderPermissionState> => {
  const request = (handle as LocalFolderDirectoryHandle).requestPermission;
  if (typeof request !== "function") return "granted";
  return request.call(handle, { mode });
};

const nextMountUpdatedAt = (previous: { updatedAt?: number } | undefined): number =>
  Math.max(Date.now(), (previous?.updatedAt ?? 0) + 1);

const writeMountRecord = (next: LocalFolderMountRecord, clearSyncMeta: boolean): Promise<void> =>
  runStores([MOUNT_STORE_NAME, SYNC_META_STORE_NAME], "readwrite", (tx) => {
    tx.objectStore(MOUNT_STORE_NAME).put(next, MOUNT_KEY);
    if (clearSyncMeta) tx.objectStore(SYNC_META_STORE_NAME).clear();
  });

const formatPickerError = (error: unknown, folderKind: "roms" | "saves"): Error => {
  if (error instanceof DOMException && error.name === "SecurityError") {
    return new Error(
      folderKind === "roms"
        ? "This browser does not allow mounting that system folder. Choose a subfolder instead."
        : "This browser does not allow writing saves to that system folder. Choose a different subfolder.",
      { cause: error },
    );
  }
  return error instanceof Error ? error : new Error(String(error));
};

const readRawMount = (): Promise<unknown> =>
  runStores([MOUNT_STORE_NAME], "readonly", (tx) => tx.objectStore(MOUNT_STORE_NAME).get(MOUNT_KEY));

const readLocalFolderMount = async (): Promise<LocalFolderMountRecord | null> => {
  if (!isLocalFolderSupported()) return null;
  const raw = await withLocalFolderLock(readRawMount);
  if (raw === undefined) return null;
  if (!isReadableMountRecord(raw)) throw new Error("This local folder record can't be read by this app version.");
  return raw;
};

const readLocalFolderMountStatus = async (): Promise<LocalFolderMountStatus> => {
  if (!isLocalFolderSupported()) return { kind: "none" };
  const raw = await withLocalFolderLock(readRawMount);
  if (raw === undefined) return { kind: "none" };
  if (!isReadableMountRecord(raw)) return { kind: "unreadable" };
  const romsPermission = await queryHandlePermission(raw.romsHandle, "read");
  const savesPermission = raw.savesHandle ? await queryHandlePermission(raw.savesHandle, "readwrite") : null;
  return { kind: "mounted", mount: raw, romsPermission, savesPermission };
};

const saveRomsDirectoryHandle = async (romsHandle: FileSystemDirectoryHandle): Promise<LocalFolderMountRecord> => {
  const saved = await withLocalFolderLock(async () => {
    const previous = await readRawMount();
    if (previous !== undefined && !isReadableMountRecord(previous)) {
      throw new Error("This local folder record can't be read by this app version.");
    }
    const isSame = previous ? await isSameDirectoryHandle(previous.romsHandle, romsHandle) : false;
    const next: LocalFolderMountRecord = {
      version: 1,
      romsHandle,
      romsFolderName: romsHandle.name,
      ...(isSame && previous?.savesHandle
        ? {
            savesHandle: previous.savesHandle,
            savesFolderName: previous.savesFolderName ?? previous.savesHandle.name,
            savesSyncEnabled: previous.savesSyncEnabled,
          }
        : { savesSyncEnabled: false }),
      updatedAt: nextMountUpdatedAt(previous),
    };
    await writeMountRecord(next, !isSame);
    return next;
  });
  announceLocalFolderChanged();
  return saved;
};

const saveSavesDirectoryHandle = async (savesHandle: FileSystemDirectoryHandle): Promise<LocalFolderMountRecord> => {
  const saved = await withLocalFolderLock(async () => {
    const previous = await readRawMount();
    if (!isReadableMountRecord(previous)) {
      throw new Error("Mount a local ROMs folder before choosing a saves folder.");
    }
    const overlapsRoms =
      (await isSameDirectoryHandle(savesHandle, previous.romsHandle)) ||
      (await isDirectoryInside(savesHandle, previous.romsHandle));
    if (overlapsRoms) {
      throw new Error("Choose a saves subfolder, not the ROMs folder itself or a folder above it.");
    }
    const isSame = previous.savesHandle ? await isSameDirectoryHandle(previous.savesHandle, savesHandle) : false;
    const next: LocalFolderMountRecord = {
      ...previous,
      savesHandle,
      savesFolderName: savesHandle.name,
      savesSyncEnabled: true,
      updatedAt: nextMountUpdatedAt(previous),
    };
    await writeMountRecord(next, !isSame);
    return next;
  });
  announceLocalFolderChanged();
  return saved;
};

const setLocalFolderSavesSyncEnabled = async (enabled: boolean): Promise<LocalFolderMountRecord> => {
  const saved = await withLocalFolderLock(async () => {
    const previous = await readRawMount();
    if (!isReadableMountRecord(previous)) throw new Error("No local ROMs folder is mounted.");
    if (enabled && !previous.savesHandle) throw new Error("Choose a saves subfolder first.");
    const next: LocalFolderMountRecord = {
      ...previous,
      savesSyncEnabled: enabled,
      updatedAt: nextMountUpdatedAt(previous),
    };
    await writeMountRecord(next, false);
    return next;
  });
  announceLocalFolderChanged();
  return saved;
};

const clearLocalFolderSavesHandle = async (): Promise<void> => {
  await withLocalFolderLock(async () => {
    const previous = await readRawMount();
    if (!isReadableMountRecord(previous)) return;
    const next: LocalFolderMountRecord = {
      version: 1,
      romsHandle: previous.romsHandle,
      romsFolderName: previous.romsFolderName,
      savesSyncEnabled: false,
      updatedAt: nextMountUpdatedAt(previous),
    };
    await writeMountRecord(next, true);
  });
  announceLocalFolderChanged();
};

const forgetLocalFolderMount = async (): Promise<void> => {
  await withLocalFolderLock(async () => {
    await runStores([MOUNT_STORE_NAME, SYNC_META_STORE_NAME], "readwrite", (tx) => {
      tx.objectStore(MOUNT_STORE_NAME).delete(MOUNT_KEY);
      tx.objectStore(SYNC_META_STORE_NAME).clear();
    });
  });
  announceLocalFolderChanged();
};

const pickDirectory = async (
  options: { id: string; mode: LocalFolderPermissionMode; startIn?: FileSystemHandle },
  folderKind: "roms" | "saves",
): Promise<FileSystemDirectoryHandle | null> => {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (typeof picker !== "function") {
    throw new Error("Local folder mounting is not supported in this browser.");
  }
  try {
    return await trackFilePicker(() => picker.call(window, options));
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw formatPickerError(error, folderKind);
  }
};

/** Opens the Chromium directory picker (read-only) and persists the ROMs folder handle. */
const pickLocalRomsDirectory = async (): Promise<LocalFolderMountRecord | null> => {
  const handle = await pickDirectory({ id: "rom-weaver-local-roms", mode: "read" }, "roms");
  return handle ? saveRomsDirectoryHandle(handle) : null;
};

/** Opens the Chromium directory picker (readwrite) starting inside the ROMs folder and persists the saves handle. */
const pickLocalSavesDirectory = async (
  romsHandle: FileSystemDirectoryHandle,
): Promise<LocalFolderMountRecord | null> => {
  const handle = await pickDirectory({ id: "rom-weaver-local-saves", mode: "readwrite", startIn: romsHandle }, "saves");
  return handle ? saveSavesDirectoryHandle(handle) : null;
};

/** Requests ROMs folder read permission and, while user activation is active, may also request saves write access. */
const reconnectLocalFolder = async (
  options: { includeSaves?: boolean } = {},
): Promise<{ romsPermission: LocalFolderPermissionState; savesPermission: LocalFolderPermissionState | null }> => {
  const mount = await readLocalFolderMount();
  if (!mount) throw new Error("No local ROMs folder is mounted.");
  const romsPermission = await requestHandlePermission(mount.romsHandle, "read");
  let savesPermission: LocalFolderPermissionState | null = null;
  if (mount.savesHandle) {
    savesPermission = await queryHandlePermission(mount.savesHandle, "readwrite");
    const canPromptSecond =
      options.includeSaves &&
      mount.savesSyncEnabled &&
      savesPermission !== "granted" &&
      navigator.userActivation?.isActive !== false;
    if (canPromptSecond) {
      try {
        savesPermission = await requestHandlePermission(mount.savesHandle, "readwrite");
      } catch (error) {
        logger.debug("deferred saves permission prompt", { error: String(error) });
      }
    }
  }
  announceLocalFolderChanged();
  return { romsPermission, savesPermission };
};

/** Prompts for readwrite permission on the saves subfolder; callers MUST invoke this from a user gesture. */
const reconnectLocalSavesFolder = async (): Promise<LocalFolderPermissionState> => {
  const mount = await readLocalFolderMount();
  if (!mount?.savesHandle) throw new Error("No local saves subfolder is configured.");
  const state = await requestHandlePermission(mount.savesHandle, "readwrite");
  announceLocalFolderChanged();
  return state;
};

const readLocalFolderSyncMeta = async (saveId: string): Promise<LocalFolderSyncMeta | null> => {
  if (!isLocalFolderSupported()) return null;
  return withLocalFolderLock(async () => {
    const raw = await runStores([SYNC_META_STORE_NAME], "readonly", (tx) =>
      tx.objectStore(SYNC_META_STORE_NAME).get(saveId),
    );
    return isReadableSyncMeta(raw) ? copySyncMeta(raw) : null;
  });
};

const listLocalFolderSyncMeta = async (): Promise<LocalFolderSyncMeta[]> => {
  if (!isLocalFolderSupported()) return [];
  return withLocalFolderLock(async () => {
    const rawList = await runStores<unknown[]>([SYNC_META_STORE_NAME], "readonly", (tx) =>
      tx.objectStore(SYNC_META_STORE_NAME).getAll(),
    );
    return (rawList ?? []).filter(isReadableSyncMeta).map(copySyncMeta);
  });
};

const writeLocalFolderSyncMeta = async (meta: LocalFolderSyncMeta): Promise<void> => {
  await withLocalFolderLock(async () => {
    const record = copySyncMeta(meta);
    await runStores([SYNC_META_STORE_NAME], "readwrite", (tx) => {
      tx.objectStore(SYNC_META_STORE_NAME).put(record, record.saveId);
    });
  });
};

/** Atomically reads, transforms, and persists one `sync-meta` record under the metadata lock. */
const updateLocalFolderSyncMeta = async (
  saveId: string,
  updater: (current: LocalFolderSyncMeta | null) => LocalFolderSyncMeta | null,
): Promise<LocalFolderSyncMeta | null> =>
  withLocalFolderLock(async () => {
    const raw = await runStores([SYNC_META_STORE_NAME], "readonly", (tx) =>
      tx.objectStore(SYNC_META_STORE_NAME).get(saveId),
    );
    const current = isReadableSyncMeta(raw) ? copySyncMeta(raw) : null;
    const next = updater(current);
    if (!next) return current;
    const record = copySyncMeta(next);
    await runStores([SYNC_META_STORE_NAME], "readwrite", (tx) => {
      tx.objectStore(SYNC_META_STORE_NAME).put(record, record.saveId);
    });
    return record;
  });

/** Moves sync metadata when a disc's save adopts its shared save ID. */
const migrateLocalFolderSyncMeta = async (fromSaveId: string, toSaveId: string): Promise<void> => {
  if (!isLocalFolderSupported() || fromSaveId === toSaveId) return;
  await withLocalFolderLock(async () => {
    const existingTo = await runStores([SYNC_META_STORE_NAME], "readonly", (tx) =>
      tx.objectStore(SYNC_META_STORE_NAME).get(toSaveId),
    );
    if (existingTo !== undefined) return;
    const rawFrom = await runStores([SYNC_META_STORE_NAME], "readonly", (tx) =>
      tx.objectStore(SYNC_META_STORE_NAME).get(fromSaveId),
    );
    if (!isReadableSyncMeta(rawFrom)) return;
    const migrated = copySyncMeta({ ...rawFrom, saveId: toSaveId, updatedAt: Date.now() });
    await runStores([SYNC_META_STORE_NAME], "readwrite", (tx) => {
      const store = tx.objectStore(SYNC_META_STORE_NAME);
      store.put(migrated, toSaveId);
      store.delete(fromSaveId);
    });
  });
};

export type { LocalFolderFileCursor, LocalFolderMountRecord, LocalFolderMountStatus, LocalFolderSyncMeta };
export {
  clearLocalFolderSavesHandle,
  forgetLocalFolderMount,
  isSameDirectoryHandle,
  listLocalFolderSyncMeta,
  LOCAL_FOLDER_CHANGED_EVENT,
  migrateLocalFolderSyncMeta,
  pickLocalRomsDirectory,
  pickLocalSavesDirectory,
  queryHandlePermission,
  readLocalFolderMount,
  readLocalFolderMountStatus,
  readLocalFolderSyncMeta,
  reconnectLocalFolder,
  reconnectLocalSavesFolder,
  saveRomsDirectoryHandle,
  saveSavesDirectoryHandle,
  setLocalFolderSavesSyncEnabled,
  updateLocalFolderSyncMeta,
  writeLocalFolderSyncMeta,
};
