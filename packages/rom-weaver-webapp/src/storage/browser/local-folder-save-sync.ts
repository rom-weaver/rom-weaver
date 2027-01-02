import { hashBytes } from "../../lib/identify/sha256-hex.ts";
import { createLogger } from "../../lib/logging.ts";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { PS2_CORE } from "../../public/react/components/emulatorjs.ts";
import { getFileStem } from "../../public/react/emulator-download.ts";
import { hasSaveFile } from "../../public/react/emulator-player-save.ts";
import {
  importPs2MemoryCard,
  isEmulatorSaveInPlayer,
  isEmulatorSaveStorageEnabled,
  isEmptySram,
  isErasedSaveCard,
  isGameCubeCard,
  isPs2MemoryCard,
  PS2_MEMORY_CARD_ID,
  PSP_MEMORY_STICK_ID,
  readEmulatorSave,
  readEmulatorStateSlot,
  registerEmulatorSaveSyncObserver,
  saveEmulatorStateSlot,
  saveSyncedEmulatorSram,
  waitForPendingEmulatorSave,
  type EmulatorSaveSyncEvent,
} from "./emulator-saves.ts";
import { EMULATOR_STATE_SLOTS, MAX_STATE_FILE_BYTES } from "./emulator-state-slots.ts";
import {
  listLocalFolderSyncMeta,
  migrateLocalFolderSyncMeta,
  queryHandlePermission,
  readLocalFolderMount,
  readLocalFolderSyncMeta,
  updateLocalFolderSyncMeta,
  type LocalFolderFileCursor,
  type LocalFolderSyncMeta,
} from "./local-folder-store.ts";
import { captureGameCubeCards } from "./player-fs.ts";
import {
  capturePspMemoryStick,
  isPspStickInPlayer,
  isPspStickZip,
  PSP_MEMORY_STICK_LABEL,
} from "./psp-memory-stick.ts";
import { truncateToUtf8Bytes } from "../shared/file-name-normalization.ts";
import { isLocalFolderSupported } from "./local-folder-support.ts";
import { foldName, isNotFound } from "./playlist-folder-write.ts";

const logger = createLogger("local-folder-save-sync");
const MAX_DISK_SAVE_BYTES = 128 * 1024 * 1024;
const MAX_FILE_NAME_BYTES = 255;
const PS2_MEMORY_CARD_BYTES = 8_650_752;
const PATH_LOCK_PREFIX = "rom-weaver-local-folder-file:";
const textEncoder = new TextEncoder();

type LocalFolderSyncNotice = {
  kind: "conflict" | "error" | "permission-needed" | "synced";
  messageId: MessageId;
  values?: Record<string, string | number>;
  fileName?: string;
  saveId?: string;
  at: number;
};

type LocalFolderLaunchSyncInput = {
  saveId: string;
  core: string;
  fileName: string;
  relativePath: string;
  stemCollision: boolean;
};

type LocalFolderLaunchSyncResult = {
  status: "conflict" | "error" | "permission-needed" | "skipped" | "synced";
  pulledSram?: boolean;
  pulledSlots?: number[];
  conflictFiles?: string[];
};

type SavePartTarget = { part: "sram" } | { part: "state"; slot: number };

type DiskReadResult =
  | { kind: "missing" }
  | { kind: "too-large"; size: number }
  | { kind: "present"; bytes: Uint8Array; sha256: string; size: number; lastModified: number };

type SyncedWriteOutcome =
  | { status: "conflict"; conflictFileName: string; cursor: LocalFolderFileCursor }
  | { status: "error"; message: string }
  | { status: "permission-needed" }
  | { status: "written"; cursor: LocalFolderFileCursor };

const noticeListeners = new Set<() => void>();
let currentNotice: LocalFolderSyncNotice | null = null;

const publishNotice = (notice: LocalFolderSyncNotice | null) => {
  currentNotice = notice;
  for (const listener of noticeListeners) listener();
};

const subscribeLocalFolderSyncNotice = (listener: () => void): (() => void) => {
  noticeListeners.add(listener);
  return () => {
    noticeListeners.delete(listener);
  };
};

const readLocalFolderSyncNotice = (): LocalFolderSyncNotice | null => currentNotice;

const clearLocalFolderSyncNotice = (): void => publishNotice(null);

const isPermissionFailure = (error: unknown): boolean =>
  error instanceof DOMException &&
  (error.name === "NotAllowedError" || error.name === "SecurityError" || error.name === "NoModificationAllowedError");

/** One save that every game of a system shares, stored under its own ID and without save states. */
const isSharedSaveId = (saveId: string): boolean => saveId === PS2_MEMORY_CARD_ID || saveId === PSP_MEMORY_STICK_ID;

/**
 * Whether a game of `core` stores a single-file SRAM or shared memory card under its save ID. The PSP memory stick has
 * its own ID. A Wii game runs on `dolphin` too, so callers MUST pass its save core, `wii`.
 */
const coreSyncsSram = (core: string): boolean => core === PS2_CORE || hasSaveFile(core);

const formatConflictStamp = (date = new Date()): string => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
};

/** Truncates `stem` by whole code points so `stem + suffix` stays within 255 UTF-8 bytes. */
const truncateStemForSuffix = (stem: string, suffix: string): string => {
  const budget = MAX_FILE_NAME_BYTES - textEncoder.encode(suffix).byteLength;
  if (budget <= 0) return suffix.slice(0, MAX_FILE_NAME_BYTES);
  return truncateToUtf8Bytes(stem, budget) || "save";
};

const sanitizeSegment = (segment: string): string | null => {
  const trimmed = segment.trim();
  if (!trimmed || trimmed === "." || trimmed === "..") return null;
  if (/[\\/]/.test(trimmed)) return null;
  for (let index = 0; index < trimmed.length; index += 1) {
    const code = trimmed.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return null;
  }
  return trimmed;
};

const splitSaveBasePath = (saveBasePath: string): { folders: string[]; baseName: string } => {
  const parts = saveBasePath.split("/").filter(Boolean);
  const baseName = parts.pop() || "save";
  return { baseName, folders: parts };
};

const formatSaveFileName = (baseName: string, target: SavePartTarget): string => {
  if (target.part === "sram" && baseName === PS2_MEMORY_CARD_ID) return `${PS2_MEMORY_CARD_ID}.ps2`;
  if (target.part === "sram" && baseName === PSP_MEMORY_STICK_ID) return `${PSP_MEMORY_STICK_ID}.zip`;
  const suffix = target.part === "sram" ? ".srm" : `.slot${target.slot}.state`;
  return `${truncateStemForSuffix(baseName, suffix)}${suffix}`;
};

const formatConflictFileName = (baseName: string, target: SavePartTarget, stamp: string, copy = 1): string => {
  const copySuffix = copy > 1 ? `-${copy}` : "";
  if (target.part === "sram" && baseName === PS2_MEMORY_CARD_ID) {
    return `${PS2_MEMORY_CARD_ID}.conflict-${stamp}${copySuffix}.ps2`;
  }
  if (target.part === "sram" && baseName === PSP_MEMORY_STICK_ID) {
    return `${PSP_MEMORY_STICK_ID}.conflict-${stamp}${copySuffix}.zip`;
  }
  const suffix =
    target.part === "sram"
      ? `.conflict-${stamp}${copySuffix}.srm`
      : `.slot${target.slot}.conflict-${stamp}${copySuffix}.state`;
  return `${truncateStemForSuffix(baseName, suffix)}${suffix}`;
};

const resolveSaveBasePath = ({
  existingMetas,
  romRelativePath,
  saveId,
  stemCollision,
}: {
  existingMetas: readonly LocalFolderSyncMeta[];
  romRelativePath: string;
  saveId: string;
  stemCollision: boolean;
}): string => {
  if (isSharedSaveId(saveId)) return saveId;
  const rawParts = romRelativePath.split("/").filter(Boolean);
  const rawName = rawParts.pop() || saveId;
  const safeFolders = rawParts.map(sanitizeSegment).filter((part): part is string => part !== null);
  const safeFile = sanitizeSegment(rawName) || saveId;
  const folderPrefix = safeFolders.length ? `${safeFolders.join("/")}/` : "";
  const takenByOther = new Set(
    existingMetas.filter((meta) => meta.saveId !== saveId).map((meta) => foldName(meta.saveBasePath)),
  );
  const stem = stemCollision ? safeFile : getFileStem(safeFile) || safeFile;
  const primary = `${folderPrefix}${stem}`;
  if (!takenByOther.has(foldName(primary))) return primary;
  const withExt = `${folderPrefix}${safeFile}`;
  if (!takenByOther.has(foldName(withExt))) return withExt;
  return `${folderPrefix}${safeFile}-${saveId.slice(0, 8)}`;
};

const withSavePathLock = <T>(foldedRelativePath: string, action: () => Promise<T>): Promise<T> => {
  if (!globalThis.navigator?.locks) return action();
  return navigator.locks.request(`${PATH_LOCK_PREFIX}${foldedRelativePath}`, action);
};

const resolveSubdirectory = async (
  root: FileSystemDirectoryHandle,
  folders: readonly string[],
  create: boolean,
): Promise<FileSystemDirectoryHandle | null> => {
  let current = root;
  for (const segment of folders) {
    try {
      current = await current.getDirectoryHandle(segment, { create });
    } catch (error) {
      if (!create && isNotFound(error)) return null;
      throw error;
    }
  }
  return current;
};

const readDiskFile = async (directory: FileSystemDirectoryHandle, fileName: string): Promise<DiskReadResult> => {
  let handle: FileSystemFileHandle;
  try {
    handle = await directory.getFileHandle(fileName);
  } catch (error) {
    if (isNotFound(error)) return { kind: "missing" };
    throw error;
  }
  const file = await handle.getFile();
  const maxBytes = fileName.endsWith(".state") ? MAX_STATE_FILE_BYTES : MAX_DISK_SAVE_BYTES;
  if (file.size > maxBytes) return { kind: "too-large", size: file.size };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sha256 = await hashBytes(bytes);
  return { bytes, kind: "present", lastModified: file.lastModified, sha256, size: file.size };
};

const fileExists = async (directory: FileSystemDirectoryHandle, fileName: string): Promise<boolean> => {
  try {
    await directory.getFileHandle(fileName);
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
};

/** Writes `bytes` atomically without `requestPermission`, deleting a new file on failure. */
const writeDiskFilePromptFree = async (
  directory: FileSystemDirectoryHandle,
  fileName: string,
  bytes: Uint8Array,
): Promise<{ size: number; lastModified: number }> => {
  const existed = await fileExists(directory, fileName);
  const handle = await directory.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();
  try {
    await writable.write(new Uint8Array(bytes));
    await writable.close();
  } catch (error) {
    await writable.abort?.(error).catch(() => undefined);
    if (!existed) await directory.removeEntry(fileName).catch(() => undefined);
    throw error;
  }
  const written = await handle.getFile();
  return { lastModified: written.lastModified, size: written.size };
};

const findFreeConflictFileName = async (
  directory: FileSystemDirectoryHandle,
  baseName: string,
  target: SavePartTarget,
): Promise<string> => {
  const stamp = formatConflictStamp();
  for (let copy = 1; copy <= 100; copy += 1) {
    const candidate = formatConflictFileName(baseName, target, stamp, copy);
    if (!(await fileExists(directory, candidate))) return candidate;
  }
  return formatConflictFileName(baseName, target, `${stamp}-${crypto.randomUUID().slice(0, 6)}`);
};

const getCursor = (meta: LocalFolderSyncMeta, target: SavePartTarget): LocalFolderFileCursor | undefined =>
  target.part === "sram" ? meta.sram : meta.slots?.[target.slot];

const withCursor = (
  meta: LocalFolderSyncMeta,
  target: SavePartTarget,
  cursor: LocalFolderFileCursor | undefined,
): LocalFolderSyncMeta => {
  if (target.part === "sram") {
    const next: LocalFolderSyncMeta = { ...meta, updatedAt: Date.now() };
    if (cursor) next.sram = cursor;
    else delete next.sram;
    return next;
  }
  const slots = { ...meta.slots };
  if (cursor) slots[target.slot] = cursor;
  else delete slots[target.slot];
  return { ...meta, slots, updatedAt: Date.now() };
};

const canOverwriteCanonical = (
  disk: DiskReadResult,
  cursor: LocalFolderFileCursor | undefined,
  target: SavePartTarget,
): boolean => {
  if (disk.kind === "missing") return true;
  if (disk.kind === "too-large") return false;
  if (cursor && disk.sha256 === cursor.sha256) return true;
  if (!cursor && target.part === "sram" && isEmptySram(disk.bytes)) return true;
  return false;
};

const chooseConflictFileName = async ({
  baseName,
  cursor,
  directory,
  target,
}: {
  baseName: string;
  cursor: LocalFolderFileCursor | undefined;
  directory: FileSystemDirectoryHandle;
  target: SavePartTarget;
}): Promise<string> => {
  const latched = cursor?.conflictFileName;
  if (latched) {
    const existing = await readDiskFile(directory, latched);
    if (existing.kind === "missing" || (existing.kind === "present" && existing.sha256 === cursor.conflictSha256)) {
      return latched;
    }
  }
  return findFreeConflictFileName(directory, baseName, target);
};

const writeCanonicalOrConflict = async ({
  baseName,
  bytes,
  cursor,
  directory,
  fileName,
  target,
}: {
  baseName: string;
  bytes: Uint8Array;
  cursor: LocalFolderFileCursor | undefined;
  directory: FileSystemDirectoryHandle;
  fileName: string;
  target: SavePartTarget;
}): Promise<SyncedWriteOutcome> => {
  const dataSha256 = await hashBytes(bytes);
  const disk = await readDiskFile(directory, fileName);
  if (disk.kind === "present" && disk.sha256 === dataSha256) {
    return {
      cursor: {
        fileName,
        lastModified: disk.lastModified,
        sha256: dataSha256,
        size: disk.size,
        syncedAt: Date.now(),
      },
      status: "written",
    };
  }
  if (canOverwriteCanonical(disk, cursor, target)) {
    const written = await writeDiskFilePromptFree(directory, fileName, bytes);
    return {
      cursor: {
        fileName,
        lastModified: written.lastModified,
        sha256: dataSha256,
        size: written.size,
        syncedAt: Date.now(),
      },
      status: "written",
    };
  }
  const conflictFileName = await chooseConflictFileName({ baseName, cursor, directory, target });
  await writeDiskFilePromptFree(directory, conflictFileName, bytes);
  const preservedCursor: LocalFolderFileCursor = cursor
    ? { ...cursor, conflictFileName, conflictSha256: dataSha256 }
    : {
        conflictFileName,
        conflictSha256: dataSha256,
        fileName,
        lastModified: 0,
        sha256: "",
        size: 0,
        syncedAt: Date.now(),
      };
  return { conflictFileName, cursor: preservedCursor, status: "conflict" };
};

const pullingCounts = new Map<string, number>();

const isPullingGame = (saveId: string): boolean => (pullingCounts.get(saveId) ?? 0) > 0;

const withPullSuppression = async <T>(saveId: string, action: () => Promise<T>): Promise<T> => {
  pullingCounts.set(saveId, (pullingCounts.get(saveId) ?? 0) + 1);
  try {
    return await action();
  } finally {
    const remaining = (pullingCounts.get(saveId) ?? 1) - 1;
    if (remaining <= 0) pullingCounts.delete(saveId);
    else pullingCounts.set(saveId, remaining);
  }
};

const isValidDiskSram = (saveId: string, bytes: Uint8Array): boolean => {
  if (bytes.byteLength === 0 || isEmptySram(bytes)) return false;
  if (saveId === PSP_MEMORY_STICK_ID) return isPspStickZip(bytes);
  if (saveId === PS2_MEMORY_CARD_ID) {
    return bytes.byteLength === PS2_MEMORY_CARD_BYTES && isPs2MemoryCard(bytes);
  }
  return true;
};

/** A card erased in-game counts only after a sync, so a new blank card never takes the place of a save. */
const isValidPartBytes = (
  meta: LocalFolderSyncMeta,
  bytes: Uint8Array | undefined,
  target: SavePartTarget,
): bytes is Uint8Array => {
  if (!bytes || bytes.byteLength === 0) return false;
  if (target.part === "state" || isValidDiskSram(meta.saveId, bytes)) return true;
  return Boolean(getCursor(meta, target)?.sha256) && isErasedSaveCard(bytes);
};

const pullDiskPartIntoIdb = async ({
  bytes,
  label,
  saveId,
  target,
}: {
  bytes: Uint8Array;
  label: string;
  saveId: string;
  target: SavePartTarget;
}): Promise<void> =>
  withPullSuppression(saveId, async () => {
    if (target.part === "sram") {
      if (saveId === PS2_MEMORY_CARD_ID) await importPs2MemoryCard(bytes);
      else await saveSyncedEmulatorSram({ data: bytes, gameId: saveId, gameName: saveId, label });
      return;
    }
    await saveEmulatorStateSlot({ data: bytes, gameId: saveId, gameName: saveId, label, slot: target.slot });
  });

const makeCursor = (fileName: string, sha256: string, size: number, lastModified: number): LocalFolderFileCursor => ({
  fileName,
  lastModified,
  sha256,
  size,
  syncedAt: Date.now(),
});

/** `waits` marks a changed disk save the running game keeps from replacing the browser's. */
type PartOutcome = { conflictFile?: string; meta: LocalFolderSyncMeta; pulled: boolean; waits?: boolean };

const pushPartToDisk = async ({
  bytes,
  existingDir,
  fileName,
  folders,
  meta,
  savesHandle,
  sha256,
  target,
}: {
  bytes: Uint8Array;
  existingDir: FileSystemDirectoryHandle | null;
  fileName: string;
  folders: readonly string[];
  meta: LocalFolderSyncMeta;
  savesHandle: FileSystemDirectoryHandle;
  sha256?: string;
  target: SavePartTarget;
}): Promise<{ meta: LocalFolderSyncMeta; pulled: boolean }> => {
  const targetDir = existingDir ?? (await resolveSubdirectory(savesHandle, folders, true));
  if (!targetDir) return { meta, pulled: false };
  const written = await writeDiskFilePromptFree(targetDir, fileName, bytes);
  const digest = sha256 ?? (await hashBytes(bytes));
  return {
    meta: withCursor(meta, target, makeCursor(fileName, digest, written.size, written.lastModified)),
    pulled: false,
  };
};

const pullPartFromDisk = async ({
  disk,
  fileName,
  label,
  meta,
  replacesPlayer,
  target,
}: {
  disk: Extract<DiskReadResult, { kind: "present" }>;
  fileName: string;
  label: string;
  meta: LocalFolderSyncMeta;
  replacesPlayer: boolean;
  target: SavePartTarget;
}): Promise<PartOutcome> => {
  // A running player holds its save in memory; the file waits for the next launch. Check here, not before the
  // file is read: a player can start or save meanwhile.
  if (target.part === "sram" && !replacesPlayer && isEmulatorSaveInPlayer(meta.saveId)) {
    return { meta, pulled: false, waits: true };
  }
  await pullDiskPartIntoIdb({ bytes: disk.bytes, label, saveId: meta.saveId, target });
  return {
    meta: withCursor(meta, target, makeCursor(fileName, disk.sha256, disk.size, disk.lastModified)),
    pulled: true,
  };
};

const reconcilePresentPair = async ({
  browserBytes,
  cursor,
  disk,
  existingDir,
  fileName,
  folders,
  fullRelativePath,
  label,
  meta,
  replacesPlayer,
  savesHandle,
  target,
}: {
  browserBytes: Uint8Array;
  cursor: LocalFolderFileCursor | undefined;
  disk: Extract<DiskReadResult, { kind: "present" }>;
  existingDir: FileSystemDirectoryHandle | null;
  fileName: string;
  folders: readonly string[];
  fullRelativePath: string;
  label: string;
  meta: LocalFolderSyncMeta;
  replacesPlayer: boolean;
  savesHandle: FileSystemDirectoryHandle;
  target: SavePartTarget;
}): Promise<PartOutcome> => {
  const browserSha256 = await hashBytes(browserBytes);
  if (browserSha256 === disk.sha256) {
    return {
      meta: withCursor(meta, target, makeCursor(fileName, disk.sha256, disk.size, disk.lastModified)),
      pulled: false,
    };
  }
  if (cursor && disk.sha256 === cursor.sha256) {
    return pushPartToDisk({
      bytes: browserBytes,
      existingDir,
      fileName,
      folders,
      meta,
      savesHandle,
      sha256: browserSha256,
      target,
    });
  }
  if (cursor && browserSha256 === cursor.sha256) {
    return pullPartFromDisk({ disk, fileName, label, meta, replacesPlayer, target });
  }
  return { conflictFile: fullRelativePath, meta, pulled: false };
};

const hasNonBlankDiskData = (disk: DiskReadResult, target: SavePartTarget): boolean =>
  disk.kind === "too-large" ||
  (disk.kind === "present" && disk.bytes.byteLength > 0 && !(target.part === "sram" && isEmptySram(disk.bytes)));

const removeDiskFile = (directory: FileSystemDirectoryHandle, fileName: string): Promise<void> =>
  directory.removeEntry(fileName).catch((error) => {
    if (!isNotFound(error)) throw error;
  });

/** Whether the disk file still holds the state that was deleted in the browser, or is already gone. */
const isDeleteDue = (disk: DiskReadResult, cursor: LocalFolderFileCursor | undefined): boolean => {
  if (!cursor?.deletedInBrowser) return false;
  return disk.kind === "missing" || (disk.kind === "present" && disk.sha256 === cursor.sha256);
};

const finishPendingDelete = async ({
  disk,
  existingDir,
  fileName,
  meta,
  target,
}: {
  disk: DiskReadResult;
  existingDir: FileSystemDirectoryHandle | null;
  fileName: string;
  meta: LocalFolderSyncMeta;
  target: SavePartTarget;
}): Promise<{ meta: LocalFolderSyncMeta; pulled: boolean }> => {
  if (existingDir && disk.kind === "present") await removeDiskFile(existingDir, fileName);
  return { meta: withCursor(meta, target, undefined), pulled: false };
};

const reconcileLockedPart = async ({
  browserBytes,
  fileName,
  folders,
  fullRelativePath,
  label,
  meta,
  replacesPlayer,
  savesHandle,
  target,
}: {
  browserBytes: Uint8Array | undefined;
  fileName: string;
  folders: readonly string[];
  fullRelativePath: string;
  label: string;
  meta: LocalFolderSyncMeta;
  replacesPlayer: boolean;
  savesHandle: FileSystemDirectoryHandle;
  target: SavePartTarget;
}): Promise<PartOutcome> => {
  const existingDir = await resolveSubdirectory(savesHandle, folders, false);
  const disk = existingDir ? await readDiskFile(existingDir, fileName) : ({ kind: "missing" } as const);
  const cursor = getCursor(meta, target);
  const validBrowser = isValidPartBytes(meta, browserBytes, target) ? browserBytes : undefined;
  const validDisk = disk.kind === "present" && isValidPartBytes(meta, disk.bytes, target) ? disk : undefined;
  if (!validBrowser) {
    if (isDeleteDue(disk, cursor)) return finishPendingDelete({ disk, existingDir, fileName, meta, target });
    if (!validDisk) return { meta, pulled: false };
    return pullPartFromDisk({ disk: validDisk, fileName, label, meta, replacesPlayer, target });
  }
  if (!validDisk) {
    if (hasNonBlankDiskData(disk, target)) return { conflictFile: fullRelativePath, meta, pulled: false };
    return pushPartToDisk({ bytes: validBrowser, existingDir, fileName, folders, meta, savesHandle, target });
  }
  return reconcilePresentPair({
    browserBytes: validBrowser,
    cursor,
    disk: validDisk,
    existingDir,
    fileName,
    folders,
    fullRelativePath,
    label,
    meta,
    replacesPlayer,
    savesHandle,
    target,
  });
};

const readBrowserSavePart = async (saveId: string, target: SavePartTarget): Promise<Uint8Array | undefined> => {
  if (target.part === "state") return readEmulatorStateSlot(saveId, target.slot);
  return (await readEmulatorSave(saveId))?.sram;
};

const reconcileOnePart = async ({
  label,
  meta,
  replacesPlayer = false,
  savesHandle,
  target,
}: {
  label: string;
  meta: LocalFolderSyncMeta;
  replacesPlayer?: boolean;
  savesHandle: FileSystemDirectoryHandle;
  target: SavePartTarget;
}): Promise<PartOutcome> => {
  const { baseName, folders } = splitSaveBasePath(meta.saveBasePath);
  const fileName = formatSaveFileName(baseName, target);
  const fullRelativePath = folders.length ? `${folders.join("/")}/${fileName}` : fileName;
  return withSavePathLock(foldName(fullRelativePath), async () => {
    const freshMeta = (await readLocalFolderSyncMeta(meta.saveId)) ?? meta;
    const browserBytes = await readBrowserSavePart(meta.saveId, target);
    const prevCursor = getCursor(freshMeta, target);
    const outcome = await reconcileLockedPart({
      browserBytes,
      fileName,
      folders,
      fullRelativePath,
      label,
      meta: freshMeta,
      replacesPlayer,
      savesHandle,
      target,
    });
    const nextCursor = getCursor(outcome.meta, target);
    if (nextCursor !== prevCursor) {
      const updated = await updateLocalFolderSyncMeta(meta.saveId, (latest) =>
        withCursor(latest ?? freshMeta, target, nextCursor),
      );
      if (updated) return { ...outcome, meta: updated };
    }
    return outcome;
  });
};

type SaveIdQueue = {
  chain: Promise<void>;
  pendingSram?: Uint8Array;
};

const queues = new Map<string, SaveIdQueue>();

const enqueueForSaveId = (saveId: string, task: () => Promise<void>): Promise<void> => {
  const entry = queues.get(saveId) ?? { chain: Promise.resolve() };
  const next = entry.chain.then(task, task).finally(() => {
    if (queues.get(saveId)?.chain === next && !entry.pendingSram) queues.delete(saveId);
  });
  entry.chain = next;
  queues.set(saveId, entry);
  return next;
};

const enqueueReturnForSaveId = <T>(saveId: string, task: () => Promise<T>): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    void enqueueForSaveId(saveId, async () => {
      try {
        resolve(await task());
      } catch (error) {
        reject(error);
      }
    });
  });

const flushLocalFolderSyncQueue = async (saveId?: string): Promise<void> => {
  if (saveId) {
    while (queues.has(saveId)) await queues.get(saveId)?.chain;
    return;
  }
  while (queues.size > 0) {
    await Promise.allSettled([...queues.values()].map((entry) => entry.chain));
  }
};

const readWritableSavesHandle = async (): Promise<
  { status: "ok"; handle: FileSystemDirectoryHandle } | { status: "permission-needed" } | { status: "skipped" }
> => {
  if (!(isLocalFolderSupported() && isEmulatorSaveStorageEnabled())) return { status: "skipped" };
  const mount = await readLocalFolderMount();
  if (!(mount?.savesSyncEnabled && mount.savesHandle)) return { status: "skipped" };
  const permission = await queryHandlePermission(mount.savesHandle, "readwrite");
  if (permission !== "granted") return { status: "permission-needed" };
  return { handle: mount.savesHandle, status: "ok" };
};

/** The local-folder games launched while sync is started, by save ID. */
const launchedGames = new Map<string, LocalFolderLaunchSyncInput>();

const buildSyncMeta = (
  input: LocalFolderLaunchSyncInput,
  existingMetas: readonly LocalFolderSyncMeta[],
): LocalFolderSyncMeta => {
  const previous = existingMetas.find((item) => item.saveId === input.saveId);
  const saveBasePath =
    previous?.saveBasePath ??
    resolveSaveBasePath({
      existingMetas,
      romRelativePath: input.relativePath,
      saveId: input.saveId,
      stemCollision: input.stemCollision,
    });
  return {
    ...(previous ?? { version: 1 as const }),
    romRelativePath: isSharedSaveId(input.saveId) ? "" : input.relativePath,
    saveBasePath,
    saveId: input.saveId,
    syncSram: input.saveId === PSP_MEMORY_STICK_ID || coreSyncsSram(input.core),
    updatedAt: Date.now(),
  };
};

/**
 * Reads a game's sync record, creating one for a launched game that lacks it (a launch without saves folder access
 * creates none, and changing the saves folder clears them).
 */
const ensureSyncMeta = async (saveId: string): Promise<LocalFolderSyncMeta | null> => {
  const existing = await readLocalFolderSyncMeta(saveId);
  const input = launchedGames.get(saveId);
  if (existing || !input) return existing;
  const created = buildSyncMeta(input, await listLocalFolderSyncMeta());
  return updateLocalFolderSyncMeta(saveId, (latest) => latest ?? created);
};

/** Records that a state slot delete still has to reach the disk, or that the slot holds a state again. */
const setSlotDeletePending = async (saveId: string, slot: number, isPending: boolean): Promise<void> => {
  await updateLocalFolderSyncMeta(saveId, (latest) => {
    const cursor = latest?.slots?.[slot];
    if (!(latest && cursor) || Boolean(cursor.deletedInBrowser) === isPending) return null;
    const { deletedInBrowser: _, ...rest } = cursor;
    return withCursor(latest, { part: "state", slot }, isPending ? { ...rest, deletedInBrowser: true } : rest);
  });
};

/** `readBytes` runs only when a folder takes the save. Unpacking a state takes time and memory. */
const performDiskWrite = async (
  saveId: string,
  target: SavePartTarget,
  readBytes: () => Promise<Uint8Array | undefined>,
): Promise<void> => {
  if (target.part === "state") await setSlotDeletePending(saveId, target.slot, false);
  const saves = await readWritableSavesHandle();
  if (saves.status === "skipped") return;
  if (saves.status === "permission-needed") {
    publishNotice({
      at: Date.now(),
      kind: "permission-needed",
      messageId: "ui.localFolder.sync.reconnectToResume",
      saveId,
    });
    return;
  }
  const meta = await ensureSyncMeta(saveId);
  if (!meta) return;
  if (target.part === "sram" && !meta.syncSram) return;
  // Shared saves have no save states here; PS2 save states stay in browser storage.
  if (target.part === "state" && isSharedSaveId(saveId)) return;
  const { baseName, folders } = splitSaveBasePath(meta.saveBasePath);
  const fileName = formatSaveFileName(baseName, target);
  const fullRelativePath = folders.length ? `${folders.join("/")}/${fileName}` : fileName;
  try {
    const bytes = await readBytes();
    // No bytes means that the slot was deleted since.
    if (!bytes || (target.part === "sram" && !isValidPartBytes(meta, bytes, target))) return;
    await withSavePathLock(foldName(fullRelativePath), async () => {
      const freshMeta = (await readLocalFolderSyncMeta(saveId)) ?? meta;
      const directory = await resolveSubdirectory(saves.handle, folders, true);
      if (!directory) return;
      const outcome = await writeCanonicalOrConflict({
        baseName,
        bytes,
        cursor: getCursor(freshMeta, target),
        directory,
        fileName,
        target,
      });
      if (outcome.status === "written") {
        await updateLocalFolderSyncMeta(saveId, (latest) =>
          latest ? withCursor(latest, target, outcome.cursor) : null,
        );
        if (currentNotice?.saveId === saveId && currentNotice.kind !== "synced") publishNotice(null);
      } else if (outcome.status === "conflict") {
        await updateLocalFolderSyncMeta(saveId, (latest) =>
          latest ? withCursor(latest, target, outcome.cursor) : null,
        );
        publishNotice({
          at: Date.now(),
          fileName: outcome.conflictFileName,
          kind: "conflict",
          messageId: "ui.localFolder.sync.writeConflict",
          values: { conflictFileName: outcome.conflictFileName, fileName },
          saveId,
        });
      }
    });
  } catch (error) {
    if (isPermissionFailure(error)) {
      publishNotice({
        at: Date.now(),
        kind: "permission-needed",
        messageId: "ui.localFolder.sync.permissionRevoked",
        saveId,
      });
      return;
    }
    logger.warn("failed to sync save to local folder", { error: String(error), fullRelativePath, saveId });
    publishNotice({
      at: Date.now(),
      fileName: fullRelativePath,
      kind: "error",
      messageId: "ui.localFolder.sync.writeFailed",
      values: { fileName },
      saveId,
    });
  }
};

const performDiskSlotDelete = async (saveId: string, slot: number): Promise<void> => {
  if (isSharedSaveId(saveId)) return;
  await setSlotDeletePending(saveId, slot, true);
  const saves = await readWritableSavesHandle();
  if (saves.status !== "ok") return;
  const meta = await readLocalFolderSyncMeta(saveId);
  const target: SavePartTarget = { part: "state", slot };
  if (!(meta && getCursor(meta, target))) return;
  const { baseName, folders } = splitSaveBasePath(meta.saveBasePath);
  const fileName = formatSaveFileName(baseName, target);
  const fullRelativePath = folders.length ? `${folders.join("/")}/${fileName}` : fileName;
  try {
    await withSavePathLock(foldName(fullRelativePath), async () => {
      const freshMeta = await readLocalFolderSyncMeta(saveId);
      const cursor = freshMeta ? getCursor(freshMeta, target) : undefined;
      if (!(freshMeta && cursor)) return;
      const directory = await resolveSubdirectory(saves.handle, folders, false);
      if (directory) {
        const disk = await readDiskFile(directory, fileName);
        // Remove the disk file only if its bytes match the last synced copy.
        if (disk.kind === "present" && disk.sha256 === cursor.sha256) {
          await removeDiskFile(directory, fileName);
        }
      }
      await updateLocalFolderSyncMeta(saveId, (latest) => (latest ? withCursor(latest, target, undefined) : null));
    });
  } catch (error) {
    logger.warn("failed to remove synced save state from local folder", { error: String(error), fullRelativePath });
  }
};

const scheduleSramSync = (saveId: string, bytes: Uint8Array) => {
  const existing = queues.get(saveId);
  if (existing) {
    const hadPending = existing.pendingSram !== undefined;
    existing.pendingSram = bytes;
    if (hadPending) return;
  }
  const entry = queues.get(saveId) ?? { chain: Promise.resolve() };
  entry.pendingSram = bytes;
  queues.set(saveId, entry);
  void enqueueForSaveId(saveId, async () => {
    const current = queues.get(saveId);
    const snapshot = current?.pendingSram;
    if (!(snapshot && current)) return;
    current.pendingSram = undefined;
    await performDiskWrite(saveId, { part: "sram" }, async () => snapshot);
  });
};

const reportSramConflict = async (saveId: string): Promise<void> => {
  const saves = await readWritableSavesHandle();
  if (saves.status === "skipped") return;
  publishNotice({ at: Date.now(), kind: "conflict", messageId: "ui.localFolder.sync.otherTabConflict", saveId });
};

const adoptSave = (fromSaveId: string, toSaveId: string): void => {
  const launched = launchedGames.get(fromSaveId);
  if (launched) launchedGames.set(toSaveId, { ...launched, saveId: toSaveId });
  launchedGames.delete(fromSaveId);
  void enqueueForSaveId(toSaveId, () => migrateLocalFolderSyncMeta(fromSaveId, toSaveId));
};

const handleSaveSyncEvent = (event: EmulatorSaveSyncEvent) => {
  if (!isLocalFolderSupported()) return;
  if (event.kind === "adopted") {
    adoptSave(event.fromGameId, event.toGameId);
    return;
  }
  // Skip events from this game's own pull, so pulled bytes are not written back to disk.
  if (isPullingGame(event.gameId)) return;
  if (event.kind === "sram-conflict") {
    void enqueueForSaveId(event.gameId, () => reportSramConflict(event.gameId)).catch((error) => {
      logger.warn("could not report a save conflict", { error: String(error), saveId: event.gameId });
    });
    return;
  }
  if (event.kind === "sram") {
    scheduleSramSync(event.gameId, event.data);
    return;
  }
  if (event.kind === "state") {
    void enqueueForSaveId(event.gameId, () =>
      performDiskWrite(event.gameId, { part: "state", slot: event.slot }, () =>
        readEmulatorStateSlot(event.gameId, event.slot),
      ),
    );
    return;
  }
  if (event.kind === "state-deleted") {
    void enqueueForSaveId(event.gameId, () => performDiskSlotDelete(event.gameId, event.slot));
  }
};

let stopObserver: (() => void) | null = null;

/** Registers the app-level save-sync observer once on supported browsers. */
const ensureLocalFolderSaveSyncStarted = (): (() => void) => {
  if (!isLocalFolderSupported()) return () => undefined;
  stopObserver ??= registerEmulatorSaveSyncObserver(handleSaveSyncEvent);
  return () => {
    stopObserver?.();
    stopObserver = null;
    launchedGames.clear();
  };
};

const reconcileAllSlots = async ({
  initialMeta,
  label,
  savesHandle,
}: {
  initialMeta: LocalFolderSyncMeta;
  label: string;
  savesHandle: FileSystemDirectoryHandle;
}): Promise<{ conflictFiles: string[]; pulledSlots: number[] }> => {
  const pulledSlots: number[] = [];
  const conflictFiles: string[] = [];
  // A shared save has no save-state slots to reconcile.
  if (isSharedSaveId(initialMeta.saveId)) return { conflictFiles, pulledSlots };
  let meta = initialMeta;
  for (let slot = 1; slot <= EMULATOR_STATE_SLOTS; slot += 1) {
    const slotOutcome = await reconcileOnePart({
      label,
      meta,
      savesHandle,
      target: { part: "state", slot },
    });
    meta = slotOutcome.meta;
    if (slotOutcome.pulled) pulledSlots.push(slot);
    if (slotOutcome.conflictFile) conflictFiles.push(slotOutcome.conflictFile);
  }
  return { conflictFiles, pulledSlots };
};

type ReconcileOutcome = { conflictFiles: string[]; pulledSlots: number[]; pulledSram: boolean; waits: boolean };

const runReconcileMetaWithDisk = async (
  initialMeta: LocalFolderSyncMeta,
  savesHandle: FileSystemDirectoryHandle,
  label: string,
  replacesPlayer: boolean,
): Promise<ReconcileOutcome> => {
  const baseMeta =
    (await updateLocalFolderSyncMeta(initialMeta.saveId, (latest) => ({
      ...(latest ?? initialMeta),
      romRelativePath: initialMeta.romRelativePath,
      saveBasePath: initialMeta.saveBasePath,
      syncSram: initialMeta.syncSram,
      updatedAt: Date.now(),
    }))) ?? initialMeta;
  let meta = baseMeta;
  let pulledSram = false;
  let waits = false;
  const conflictFiles: string[] = [];

  const isHeld = meta.saveId === PSP_MEMORY_STICK_ID && !replacesPlayer && (await isPspStickInPlayer());
  if (meta.syncSram && !isHeld) {
    const sramOutcome = await reconcileOnePart({
      label,
      meta,
      replacesPlayer,
      savesHandle,
      target: { part: "sram" },
    });
    meta = sramOutcome.meta;
    pulledSram = sramOutcome.pulled;
    waits = sramOutcome.waits ?? false;
    if (sramOutcome.conflictFile) conflictFiles.push(sramOutcome.conflictFile);
  }

  const slotResult = await reconcileAllSlots({
    initialMeta: meta,
    label,
    savesHandle,
  });
  conflictFiles.push(...slotResult.conflictFiles);
  return { conflictFiles, pulledSlots: slotResult.pulledSlots, pulledSram, waits };
};

const reconcileMetaWithDisk = async (
  initialMeta: LocalFolderSyncMeta,
  savesHandle: FileSystemDirectoryHandle,
  label: string,
  { replacesPlayer = false } = {},
): Promise<ReconcileOutcome> =>
  enqueueReturnForSaveId(initialMeta.saveId, () =>
    runReconcileMetaWithDisk(initialMeta, savesHandle, label, replacesPlayer),
  );

/**
 * Reconciles IndexedDB and disk saves before mounting the emulator iframe for a local-folder ROM, never prompting for
 * permission or overwriting an untracked or diverged disk file that holds save data.
 */
const reconcileLaunchedGame = async (input: LocalFolderLaunchSyncInput): Promise<LocalFolderLaunchSyncResult> => {
  launchedGames.set(input.saveId, input);
  await waitForPendingEmulatorSave();
  await flushLocalFolderSyncQueue(input.saveId);
  const saves = await readWritableSavesHandle();
  if (saves.status === "skipped") return { status: "skipped" };
  if (saves.status === "permission-needed") {
    publishNotice({
      at: Date.now(),
      kind: "permission-needed",
      messageId: "ui.localFolder.sync.reconnectToSync",
      saveId: input.saveId,
    });
    return { status: "permission-needed" };
  }
  try {
    const meta = buildSyncMeta(input, await listLocalFolderSyncMeta());
    // The launched game replaces the one that runs here, so that one MUST NOT hold back the pull.
    const { conflictFiles, pulledSlots, pulledSram } = await reconcileMetaWithDisk(meta, saves.handle, input.fileName, {
      replacesPlayer: true,
    });
    if (conflictFiles.length) {
      publishNotice({
        at: Date.now(),
        fileName: conflictFiles[0],
        kind: "conflict",
        messageId: "ui.localFolder.sync.launchConflict",
        values: { fileNames: conflictFiles.join(", ") },
        saveId: input.saveId,
      });
      return { conflictFiles, pulledSlots, pulledSram, status: "conflict" };
    }
    if (currentNotice?.saveId === input.saveId) publishNotice(null);
    return { pulledSlots, pulledSram, status: "synced" };
  } catch (error) {
    if (isPermissionFailure(error)) {
      publishNotice({
        at: Date.now(),
        kind: "permission-needed",
        messageId: "ui.localFolder.sync.permissionDenied",
        saveId: input.saveId,
      });
      return { status: "permission-needed" };
    }
    logger.warn("launch save reconciliation failed", { error: String(error), saveId: input.saveId });
    publishNotice({
      at: Date.now(),
      kind: "error",
      messageId: "ui.localFolder.sync.readFailed",
      saveId: input.saveId,
    });
    return { status: "error" };
  }
};

const PSP_STICK_SYNC_INPUT: LocalFolderLaunchSyncInput = {
  core: "psp",
  fileName: PSP_MEMORY_STICK_LABEL,
  relativePath: "",
  saveId: PSP_MEMORY_STICK_ID,
  stemCollision: false,
};

/** Like [reconcileLaunchedGame], and a PSP game's memory stick, which has a record of its own. */
const reconcileLocalFolderSavesOnLaunch = async (
  input: LocalFolderLaunchSyncInput,
): Promise<LocalFolderLaunchSyncResult> => {
  if (input.core === "dolphin") await captureGameCubeCards();
  if (input.core !== "psp") return reconcileLaunchedGame(input);
  await capturePspMemoryStick();
  const stick = await reconcileLaunchedGame(PSP_STICK_SYNC_INPUT);
  const game = await reconcileLaunchedGame(input);
  // The game's clean result MUST NOT hide what went wrong with the stick.
  return stick.status === "synced" ? game : stick;
};

/** A stored GameCube card syncs even when its record, made before this game's last launch, leaves SRAM out. */
const includeGameCubeCard = async (meta: LocalFolderSyncMeta): Promise<LocalFolderSyncMeta> => {
  if (meta.syncSram) return meta;
  const sram = (await readEmulatorSave(meta.saveId))?.sram;
  return sram && isGameCubeCard(sram) ? { ...meta, syncSram: true } : meta;
};

/** Reconciles every mapped game in `sync-meta` against the connected saves folder. */
const syncAllMappedLocalFolderSaves = async (): Promise<{
  status: "conflict" | "error" | "permission-needed" | "skipped" | "synced";
  syncedCount: number;
  conflictFiles: string[];
}> => {
  await waitForPendingEmulatorSave();
  await flushLocalFolderSyncQueue();
  const saves = await readWritableSavesHandle();
  if (saves.status === "skipped") return { conflictFiles: [], status: "skipped", syncedCount: 0 };
  if (saves.status === "permission-needed") return { conflictFiles: [], status: "permission-needed", syncedCount: 0 };
  const conflictFiles: string[] = [];
  let syncedCount = 0;
  try {
    await capturePspMemoryStick();
    await captureGameCubeCards();
    // A stored memory stick syncs even when no PSP game has launched in this page.
    if (await readEmulatorSave(PSP_MEMORY_STICK_ID)) launchedGames.set(PSP_MEMORY_STICK_ID, PSP_STICK_SYNC_INPUT);
    for (const saveId of launchedGames.keys()) await ensureSyncMeta(saveId);
    const metas = await listLocalFolderSyncMeta();
    for (const meta of metas) {
      const fileLabel = meta.romRelativePath.split("/").pop() || meta.saveBasePath;
      const label = meta.saveId === PSP_MEMORY_STICK_ID ? PSP_MEMORY_STICK_LABEL : fileLabel;
      const result = await reconcileMetaWithDisk(await includeGameCubeCard(meta), saves.handle, label);
      conflictFiles.push(...result.conflictFiles);
      if (!result.waits) syncedCount += 1;
    }
  } catch (error) {
    logger.warn("manual local folder sync failed", { error: String(error) });
    publishNotice({
      at: Date.now(),
      kind: "error",
      messageId: "ui.localFolder.sync.allFailed",
    });
    return { conflictFiles, status: "error", syncedCount };
  }
  if (conflictFiles.length) {
    publishNotice({
      at: Date.now(),
      fileName: conflictFiles[0],
      kind: "conflict",
      messageId: "ui.localFolder.sync.allDiverged",
      values: { fileNames: conflictFiles.join(", ") },
    });
    return { conflictFiles, status: "conflict", syncedCount };
  }
  publishNotice({
    at: Date.now(),
    kind: "synced",
    messageId: syncedCount ? "ui.localFolder.sync.synced" : "ui.localFolder.sync.ready",
    values: { count: syncedCount },
  });
  return { conflictFiles: [], status: "synced", syncedCount };
};

export {
  clearLocalFolderSyncNotice,
  coreSyncsSram,
  ensureLocalFolderSaveSyncStarted,
  flushLocalFolderSyncQueue,
  formatConflictFileName,
  formatConflictStamp,
  formatSaveFileName,
  hashBytes,
  isSharedSaveId,
  isValidDiskSram,
  readLocalFolderSyncNotice,
  reconcileLocalFolderSavesOnLaunch,
  resolveSaveBasePath,
  subscribeLocalFolderSyncNotice,
  syncAllMappedLocalFolderSaves,
  truncateStemForSuffix,
};
