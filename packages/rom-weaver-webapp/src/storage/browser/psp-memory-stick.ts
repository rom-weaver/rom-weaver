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
import { readPlayerFiles } from "./player-fs.ts";

const logger = createLogger("psp-memory-stick");

const PSP_MEMORY_STICK_LABEL = "PlayStation Portable memory stick";
/**
 * The hashes of the file sets already stored or applied, newest last. The newest is what the player storage and the
 * stored zip last agreed on. Tabs share that storage, so an older player can write an older set back to it.
 */
const SEEN_KEY = "rom-weaver-psp-memory-stick-seen";
const SEEN_LIMIT = 32;
/** The conflicting copy that takes the player storage's files until they match the stored stick again. */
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

/** What one holder of the files, a player or the player storage, last matched and where its changes go instead. */
type PspStickHolder = { agreed: string | null; conflictId: string | null };

const hashZip = (zip: Uint8Array): Promise<string> => sha256Hex(new Uint8Array(zip));

const readSeenHashes = (): string[] => localStorage.getItem(SEEN_KEY)?.split(",") ?? [];

const rememberHash = (hash: string): void => {
  const others = readSeenHashes().filter((seen) => seen !== hash);
  localStorage.setItem(SEEN_KEY, [...others, hash].slice(-SEEN_LIMIT).join(","));
};

/** Later changes of the same holder's files update the one copy. */
const keepConflictingStick = async (zip: Uint8Array, copyId: string | null): Promise<string> => {
  if (copyId) {
    await saveEmulatorSram(stickUpdate(copyId, zip));
    return copyId;
  }
  const newCopyId = await storeEmulatorSaveCopy(stickUpdate(PSP_MEMORY_STICK_ID, zip));
  logger.warn("kept the player's PSP saves as a conflicting copy");
  return newCopyId;
};

/**
 * Stores a holder's changed files. They replace the stored stick only when it is the one the holder last matched, and
 * go to a conflicting copy otherwise. No files never replaces a stored stick, as a cleared file system looks the same.
 */
const storeChangedFiles = async (files: readonly PspSaveFile[], holder: PspStickHolder): Promise<void> => {
  if (!files.length) return;
  const zip = createStoredZip(files);
  const hash = await hashZip(zip);
  const stored = (await readEmulatorSave(PSP_MEMORY_STICK_ID))?.sram;
  if (stored && hash === holder.agreed) return;
  const storedHash = stored ? await hashZip(stored) : null;
  if (storedHash === null || storedHash === hash || storedHash === holder.agreed) {
    if (storedHash !== hash) await saveEmulatorSram(stickUpdate(PSP_MEMORY_STICK_ID, zip));
    holder.conflictId = null;
  } else holder.conflictId = await keepConflictingStick(zip, holder.conflictId);
  holder.agreed = hash;
  rememberHash(hash);
};

/** Stores what the player storage holds, unless that is a set already handled. */
const storePlayerStorageFiles = async (files: readonly PspSaveFile[]): Promise<void> => {
  if (!files.length) return;
  const seen = readSeenHashes();
  const stored = (await readEmulatorSave(PSP_MEMORY_STICK_ID))?.sram;
  if (stored && seen.includes(await hashZip(createStoredZip(files)))) return;
  const holder = { agreed: seen.at(-1) ?? null, conflictId: localStorage.getItem(CONFLICT_KEY) };
  await storeChangedFiles(files, holder);
  if (holder.conflictId) localStorage.setItem(CONFLICT_KEY, holder.conflictId);
  else localStorage.removeItem(CONFLICT_KEY);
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
    await inTurn(async () => storePlayerStorageFiles(await readPlayerFiles(PSP_SAVEDATA_DIR, () => true)));
  } catch (error) {
    logger.warn("could not read the player's PSP saves", { error: String(error) });
  }
};

type PspStickPlayer = {
  /** Stores the player's files, then says how to bring them up to the stored stick. `null` when they match. */
  load: (playerFiles: readonly PspSaveFile[]) => Promise<PspStickPlan | null>;
  /** Call once the player's stored files match the plan from `load`. */
  applied: (hash: string) => void;
  changed: (files: readonly PspSaveFile[]) => Promise<void>;
};

/** Each player is compared with what it loaded, so it cannot replace what another player stored since. */
const openPspStickPlayer = (): PspStickPlayer => {
  const holder: PspStickHolder = { agreed: null, conflictId: null };
  const match = (hash: string) => {
    holder.agreed = hash;
    holder.conflictId = null;
    rememberHash(hash);
  };
  return {
    applied: (hash) => {
      localStorage.removeItem(CONFLICT_KEY);
      match(hash);
    },
    changed: async (playerFiles) => {
      if (!isEmulatorSaveStorageEnabled()) return;
      const files = playerFiles.filter(({ path }) => isSavePath(path));
      await inTurn(() => storeChangedFiles(files, holder));
    },
    load: (playerFiles) =>
      inTurn(async () => {
        if (!isEmulatorSaveStorageEnabled()) return null;
        const files = playerFiles.filter(({ path }) => isSavePath(path));
        await storePlayerStorageFiles(files);
        const stored = (await readEmulatorSave(PSP_MEMORY_STICK_ID))?.sram;
        if (!stored) return null;
        const write = readPspStickFiles(stored);
        if (!write) throw new Error("The stored PSP memory stick cannot be read.");
        const hash = await hashZip(stored);
        if (files.length && (await hashZip(createStoredZip(files))) === hash) {
          match(hash);
          return null;
        }
        // Should the plan not be applied, this player's changes go to the copy that holds its files.
        holder.conflictId = localStorage.getItem(CONFLICT_KEY);
        const kept = new Set(write.map(({ path }) => path));
        return { hash, remove: files.flatMap(({ path }) => (kept.has(path) ? [] : [path])), write };
      }),
  };
};

type PspStickHost = { open: typeof openPspStickPlayer };

/** Gives PSP players the stored stick. */
const installPspMemoryStickHost = (): void => {
  const host = globalThis as typeof globalThis & { __romWeaverPspMemoryStick?: PspStickHost };
  host.__romWeaverPspMemoryStick ??= { open: openPspStickPlayer };
};

export type { PspSaveFile, PspStickPlayer };
export {
  capturePspMemoryStick,
  installPspMemoryStickHost,
  isPspStickInPlayer,
  isPspStickZip,
  PSP_MEMORY_STICK_LABEL,
  PSP_PLAYER_LOCK,
};
