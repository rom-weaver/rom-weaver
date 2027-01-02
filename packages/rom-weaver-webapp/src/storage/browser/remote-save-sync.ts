/**
 * Keeps in-game saves, save states, and settings the same here and on the WebDAV server.
 * Every file has a cursor: the SHA-256 of its contents when both copies last agreed.
 */

import { createLogger } from "../../lib/logging.ts";
import {
  listRemoteFolder,
  makeRemoteFolders,
  readRemoteFile,
  type RemoteEntry,
  writeRemoteFile,
} from "../../lib/remote/remote-directory.ts";
import { RemoteFetchError } from "../../lib/remote/remote-file-fetch.ts";
import { readRemotePassword, remoteAuthorization } from "../../lib/remote/remote-server.ts";
import {
  askSaveSyncChoice,
  isSaveSyncEnabled,
  publishSaveSyncNotice,
  readSaveSyncNotice,
  readSyncCursor,
  readSyncServer,
  syncFolderPath,
  writeSyncCursor,
  type SaveSyncConflict,
  type SyncCursor,
} from "../../lib/remote/save-sync-state.ts";
import {
  importPs2MemoryCard,
  isEmptySram,
  isEmulatorSaveStorageEnabled,
  isErasedSaveCard,
  isEmulatorSaveInPlayer,
  listEmulatorSaveSha1s,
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
import {
  createEmulatorSettingsExport,
  readEmulatorSettings,
  replaceEmulatorSettings,
  subscribeEmulatorSettings,
} from "./emulator-settings.ts";
import { createDefaultEmulatorSettingsStore, parseEmulatorSettingsExport } from "./emulator-settings-schema.ts";
import { EMULATOR_STATE_SLOTS, MAX_STATE_FILE_BYTES } from "./emulator-state-slots.ts";
import {
  coreSyncsSram,
  formatConflictFileName,
  formatConflictStamp,
  formatSaveFileName,
  hashBytes,
  isSharedSaveId,
  isValidDiskSram,
} from "./local-folder-save-sync.ts";
import { captureGameCubeCards } from "./player-fs.ts";
import { capturePspMemoryStick, isPspStickInPlayer, PSP_MEMORY_STICK_LABEL } from "./psp-memory-stick.ts";

const logger = createLogger("remote-save-sync");
const LOCK_NAME = "rom-weaver-remote-save-sync";
const MAX_SERVER_FILE_BYTES = 128 * 1024 * 1024;
const SETTINGS_FILE_NAME = "emulator-settings.json";
const SETTINGS_PUSH_DELAY_MS = 3000;
/** How long a game start waits for the server before it goes on without it. */
const LAUNCH_TIMEOUT_MS = 20_000;
const REQUEST_TIMEOUT_MS = 120_000;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/** One file kept on both sides. */
type SyncItem = {
  /** Below the sync folder, `""` or ending with `/`. */
  folder: string;
  fileName: string;
  part: SaveSyncConflict["part"];
  slot?: number;
  saveId?: string;
  name?: string;
  /** Set for a launch, where the player that runs now is about to go. */
  replacesPlayer?: boolean;
  conflictFileName: (stamp: string) => string;
  /** This device's copy, or undefined when it holds nothing worth sending. */
  readLocal: (cursor: SyncCursor | undefined) => Promise<Uint8Array | undefined>;
  writeLocal: (bytes: Uint8Array) => Promise<void>;
  /** `"blank"` may be written over. `"foreign"` is left alone, as it is not something this app wrote. */
  inspect: (bytes: Uint8Array) => "ok" | "blank" | "foreign";
  digest: (bytes: Uint8Array) => Promise<string>;
};

const itemKey = ({ folder, fileName }: SyncItem) => `${folder}${fileName}`;

type SyncDecision = "none" | "record" | "push" | "pull" | "conflict";

/** Which copy changed since both last agreed. */
const decideSync = (local: string | null, server: string | null, cursor: SyncCursor | undefined): SyncDecision => {
  if (server === null) return local === null ? "none" : "push";
  if (local === null) return cursor?.deleted && cursor.sha256 === server ? "none" : "pull";
  if (local === server) return "record";
  if (cursor?.sha256 === server) return "push";
  return cursor?.sha256 === local ? "pull" : "conflict";
};

const sortKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== "object") return value;
  const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries.map(([key, entry]) => [key, sortKeys(entry)]));
};

/** The settings alone, so the export date or key order does not read as a change. */
const settingsText = ({ games, global, systems }: ReturnType<typeof readEmulatorSettings>) =>
  JSON.stringify(sortKeys({ games, global, systems }));

const parseSettingsFile = (bytes: Uint8Array) => parseEmulatorSettingsExport(textDecoder.decode(bytes));

/** Games whose own pull is being stored, so it is not sent straight back. */
const pulling = new Set<string>();
let pullingSettings = false;

const settingsItem = (): SyncItem => ({
  conflictFileName: (stamp) => `emulator-settings.conflict-${stamp}.json`,
  digest: async (bytes) => hashBytes(textEncoder.encode(settingsText(parseSettingsFile(bytes)))),
  fileName: SETTINGS_FILE_NAME,
  folder: "",
  inspect: (bytes) => {
    try {
      parseSettingsFile(bytes);
      return "ok";
    } catch {
      return "foreign";
    }
  },
  part: "settings",
  readLocal: async (cursor) => {
    // Untouched settings on a new device give way to the server's. Once synced, a full reset is a change.
    const untouched = settingsText(readEmulatorSettings()) === settingsText(createDefaultEmulatorSettingsStore());
    return untouched && !cursor ? undefined : textEncoder.encode(createEmulatorSettingsExport());
  },
  writeLocal: async (bytes) => {
    pullingSettings = true;
    try {
      replaceEmulatorSettings(parseSettingsFile(bytes));
    } finally {
      pullingSettings = false;
    }
  },
});

const withPull = async (saveId: string, action: () => Promise<unknown>) => {
  pulling.add(saveId);
  try {
    await action();
  } finally {
    pulling.delete(saveId);
  }
};

const inspectSram = (saveId: string, bytes: Uint8Array): ReturnType<SyncItem["inspect"]> => {
  if (bytes.byteLength === 0 || isEmptySram(bytes)) return "blank";
  return isValidDiskSram(saveId, bytes) ? "ok" : "foreign";
};

const sramItem = (saveId: string, name: string | undefined): SyncItem => {
  const baseName = isSharedSaveId(saveId) ? saveId : "save";
  return {
    conflictFileName: (stamp) => formatConflictFileName(baseName, { part: "sram" }, stamp),
    digest: hashBytes,
    fileName: formatSaveFileName(baseName, { part: "sram" }),
    folder: `${saveId}/`,
    inspect: (bytes) => inspectSram(saveId, bytes),
    name,
    part: "sram",
    readLocal: async (cursor) => {
      const sram = (await readEmulatorSave(saveId))?.sram;
      if (!sram) return undefined;
      // A card erased in-game counts only after a sync. A new blank card never replaces a save.
      if (cursor && isErasedSaveCard(sram)) return sram;
      // A card this app cannot import is still returned, so that nothing is pulled over it.
      return inspectSram(saveId, sram) === "blank" ? undefined : sram;
    },
    saveId,
    writeLocal: (bytes) =>
      withPull(saveId, async () => {
        if (saveId === PS2_MEMORY_CARD_ID) {
          await importPs2MemoryCard(bytes);
          return;
        }
        const label = (await readEmulatorSave(saveId))?.label || name || saveId;
        await saveSyncedEmulatorSram({ data: bytes, gameId: saveId, gameName: saveId, label });
      }),
  };
};

const stateItem = (saveId: string, slot: number, name: string | undefined): SyncItem => ({
  conflictFileName: (stamp) => formatConflictFileName("save", { part: "state", slot }, stamp),
  digest: hashBytes,
  fileName: formatSaveFileName("save", { part: "state", slot }),
  folder: `${saveId}/`,
  inspect: (bytes) => (bytes.byteLength ? "ok" : "blank"),
  name,
  part: "state",
  readLocal: () => readEmulatorStateSlot(saveId, slot),
  saveId,
  slot,
  writeLocal: (bytes) =>
    withPull(saveId, async () => {
      const label = (await readEmulatorSave(saveId))?.label || name || saveId;
      await saveEmulatorStateSlot({ data: bytes, gameId: saveId, gameName: saveId, label, slot });
    }),
});

/** A shared card or memory stick has no save states here. */
const gameItems = (saveId: string, { name, sram }: { name?: string; sram: boolean }): SyncItem[] => {
  const items = sram ? [sramItem(saveId, name)] : [];
  if (isSharedSaveId(saveId)) return items;
  for (let slot = 1; slot <= EMULATOR_STATE_SLOTS; slot += 1) items.push(stateItem(saveId, slot, name));
  return items;
};

/** Without `deadline`, each request has its own time limit. A large library would use up a shared one. */
const openConnection = (deadline?: AbortSignal) => {
  const server = readSyncServer();
  if (!(server && isSaveSyncEnabled())) return null;
  return {
    root: syncFolderPath(server),
    get expired() {
      return deadline?.aborted ?? false;
    },
    get signal() {
      return deadline ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    },
    source: {
      authorization: remoteAuthorization(server, readRemotePassword()),
      kind: server.kind,
      rootUrl: server.rootUrl,
    },
  };
};

type Connection = NonNullable<ReturnType<typeof openConnection>>;

type Listing = { missing: boolean; files: Map<string, RemoteEntry> };

// Listed once per run, so a change another device makes later is not seen before this one writes.
const listSyncFolder = async (connection: Connection, folder: string): Promise<Listing> => {
  try {
    const entries = await listRemoteFolder(connection.source, `${connection.root}${folder}`, connection.signal);
    const files = entries.filter((entry) => entry.kind === "file").map((entry) => [entry.name, entry] as const);
    return { files: new Map(files), missing: false };
  } catch (error) {
    if (error instanceof RemoteFetchError && error.status === 404) return { files: new Map(), missing: true };
    throw error;
  }
};

const upload = async (
  connection: Connection,
  listing: Listing,
  { folder, name, bytes }: { folder: string; name: string; bytes: Uint8Array },
) => {
  const path = `${connection.root}${folder}`;
  if (listing.missing) {
    await makeRemoteFolders(connection.source, path, connection.signal);
    listing.missing = false;
  }
  await writeRemoteFile(connection.source, { data: new Blob([new Uint8Array(bytes)]), name, path }, connection.signal);
};

type ItemResult =
  | { status: "same" | "pushed" | "pulled" | "foreign" }
  | { status: "conflict"; conflict: SaveSyncConflict };

/**
 * What tells one version of a server file from the next without reading it: the ETag. The container's own storage
 * gives none. There a save state goes by its date
 * and size. Other files are read each time, as two writes in one second can share a date.
 */
const versionStamp = ({ part }: SyncItem, { etag, modifiedAt, size }: RemoteEntry): string | null => {
  if (etag) return etag;
  return part === "state" && modifiedAt !== null && size !== null ? `${modifiedAt}:${size}` : null;
};

type ItemTask = {
  connection: Connection;
  listing: Listing;
  item: SyncItem;
  key: string;
  cursor: SyncCursor | undefined;
  entry: RemoteEntry | undefined;
};

/** The server's copy of one file. `bytes` is unset when its stamp shows it has not changed since the last sync. */
type ServerCopy = { sha: string | null; bytes?: Uint8Array; foreign?: true };

const download = async ({ connection, item }: ItemTask, url: string) => {
  const maxBytes = item.part === "state" ? MAX_STATE_FILE_BYTES : MAX_SERVER_FILE_BYTES;
  return (await readRemoteFile(connection.source, url, { maxBytes, signal: connection.signal })) ?? undefined;
};

const readServerCopy = async (task: ItemTask): Promise<ServerCopy> => {
  const { cursor, entry, item } = task;
  if (!entry) return { sha: null };
  const stamp = versionStamp(item, entry);
  if (cursor && stamp && cursor.stamp === stamp) return { sha: cursor.sha256 };
  const bytes = await download(task, entry.url);
  if (!bytes) return { sha: null };
  const kind = item.inspect(bytes);
  if (kind === "foreign") return { foreign: true, sha: null };
  // A card erased in-game on another device is a change, as it is here.
  const counts = kind === "ok" || Boolean(cursor && item.part === "sram" && isErasedSaveCard(bytes));
  return { bytes, sha: counts ? await item.digest(bytes) : null };
};

const agreed = ({ entry, item, key }: ItemTask, sha256: string) =>
  writeSyncCursor(key, { sha256, stamp: entry ? versionStamp(item, entry) : null });

const sendLocal = async (task: ItemTask, local: { bytes: Uint8Array; sha: string }): Promise<ItemResult> => {
  const { connection, item, key, listing } = task;
  await upload(connection, listing, { bytes: local.bytes, folder: item.folder, name: item.fileName });
  // The new stamp is read with the next listing, along with the bytes it stands for.
  writeSyncCursor(key, { sha256: local.sha, stamp: null });
  return { status: "pushed" };
};

const takeServer = async (task: ItemTask, server: ServerCopy): Promise<ItemResult> => {
  const bytes = server.bytes ?? (task.entry ? await download(task, task.entry.url) : undefined);
  // Asked again, as a player can start while the file downloads.
  if (!(bytes && server.sha) || (await isInPlayer(task.item))) return { status: "same" };
  await task.item.writeLocal(bytes);
  agreed(task, server.sha);
  return { status: "pulled" };
};

/**
 * Both copies changed, so nothing is written until the visitor picks one.
 * The dropped copy goes to the server under a conflict name.
 */
const settleConflict = async (
  task: ItemTask,
  { keep, local, server }: { keep?: "device" | "server"; local: LocalCopy; server: ServerCopy },
): Promise<ItemResult> => {
  const { connection, entry, item, key, listing } = task;
  const dropped = keep === "device" ? server.bytes : local?.bytes;
  if (keep && local && server.bytes && dropped) {
    const name = item.conflictFileName(formatConflictStamp());
    await upload(connection, listing, { bytes: dropped, folder: item.folder, name });
    return keep === "device" ? sendLocal(task, local) : takeServer(task, server);
  }
  const { name, part, saveId, slot } = item;
  return {
    conflict: { key, name, part, saveId, serverChangedAt: entry?.modifiedAt ?? null, slot },
    status: "conflict",
  };
};

type LocalCopy = { bytes: Uint8Array; sha: string } | undefined;

const readLocalCopy = async ({ cursor, item }: ItemTask): Promise<LocalCopy> => {
  const bytes = await item.readLocal(cursor);
  return bytes ? { bytes, sha: await item.digest(bytes) } : undefined;
};

/**
 * Brings one file up to date. `pull: false` only sends, for a change made while the game runs. `keep` settles a
 * conflict.
 */
const syncItem = async (
  file: Pick<ItemTask, "connection" | "listing" | "item">,
  { pull, keep }: { pull: boolean; keep?: "device" | "server" },
): Promise<ItemResult> => {
  const { connection, listing, item } = file;
  const key = itemKey(item);
  const entry = listing.files.get(item.fileName);
  const task: ItemTask = { connection, cursor: readSyncCursor(key), entry, item, key, listing };
  const server = await readServerCopy(task);
  if (server.foreign) return { status: "foreign" };
  const local = await readLocalCopy(task);
  // Not `foreign`, which tells the visitor that the server's file is the bad one.
  if (local && item.inspect(local.bytes) === "foreign") throw new Error("The stored memory card cannot be synced.");
  const decision = decideSync(local?.sha ?? null, server.sha, task.cursor);
  if (decision === "conflict") return settleConflict(task, { keep, local, server });
  if (decision === "push" && local) return sendLocal(task, local);
  if (decision === "pull" && pull) return takeServer(task, server);
  if (decision === "record" && server.sha) agreed(task, server.sha);
  return { status: "same" };
};

type SyncSummary = {
  conflicts: SaveSyncConflict[];
  foreign: string[];
  /** The first file that could not be synced. The others still were. */
  failure?: unknown;
};

type SyncOptions = { keep?: "device" | "server"; pull: boolean };

/** A failure that every later file would meet too, so the run stops at it. */
const endsRun = (error: unknown, { listed, expired }: { listed: boolean; expired: boolean }) => {
  if (!(error instanceof RemoteFetchError)) return false;
  const refused = error.status === 401 || error.status === 403;
  // One file can run out of its time limit. A folder that cannot be listed means the server is not answering.
  const unreachable = !listed && (error.kind === "aborted" || error.kind === "blocked");
  return refused || expired || unreachable;
};

const isInPlayer = async ({ replacesPlayer, saveId }: SyncItem): Promise<boolean> => {
  if (saveId === PSP_MEMORY_STICK_ID) return !replacesPlayer && isPspStickInPlayer();
  return saveId !== undefined && isEmulatorSaveInPlayer(saveId);
};

/** Under a running player only this device's copy can win a conflict, as that replaces nothing here. */
const optionsFor = async (item: SyncItem, { keep, pull }: SyncOptions) => {
  if (!(await isInPlayer(item))) return { keep, pull };
  return { keep: keep === "device" ? keep : undefined, pull: false };
};

const syncItems = async (
  connection: Connection,
  items: readonly SyncItem[],
  options: SyncOptions,
): Promise<SyncSummary> => {
  const summary: SyncSummary = { conflicts: [], foreign: [] };
  const listings = new Map<string, Listing>();
  for (const item of items) {
    let listing = listings.get(item.folder);
    try {
      if (!listing) {
        listing = await listSyncFolder(connection, item.folder);
        listings.set(item.folder, listing);
      }
      const result = await syncItem({ connection, item, listing }, await optionsFor(item, options));
      if (result.status === "conflict") summary.conflicts.push(result.conflict);
      if (result.status === "foreign") summary.foreign.push(itemKey(item));
    } catch (error) {
      logger.warn("could not sync a file", { error: String(error), file: itemKey(item) });
      summary.failure ??= error;
      // The conflicts found so far are still asked about.
      if (endsRun(error, { expired: connection.expired, listed: listing !== undefined })) break;
    }
  }
  return summary;
};

let chain: Promise<unknown> = Promise.resolve();

/** One sync at a time, across tabs where the browser has locks. `deadline` also ends the wait for a turn. */
const inTurn = <T>(action: () => Promise<T>, deadline?: AbortSignal): Promise<T> => {
  if (globalThis.navigator?.locks) {
    const options = deadline ? { signal: deadline } : {};
    return navigator.locks.request(LOCK_NAME, options, action) as Promise<T>;
  }
  const guarded = () => {
    deadline?.throwIfAborted();
    return action();
  };
  const next = chain.then(guarded, guarded);
  chain = next.catch(() => undefined);
  if (!deadline) return next;
  const expired = new Promise<never>((_resolve, reject) => {
    deadline.addEventListener("abort", () => reject(deadline.reason), { once: true });
  });
  return Promise.race([next, expired]);
};

const reportFailure = (error: unknown, saveId?: string) => {
  logger.warn("save sync failed", { error: String(error), saveId });
  const refused = error instanceof RemoteFetchError && (error.status === 401 || error.status === 403);
  publishSaveSyncNotice({
    kind: "error",
    messageId: refused ? "ui.saveSync.denied" : "ui.saveSync.failed",
    saveId,
  });
};

const reportSummary = ({ conflicts, failure, foreign }: SyncSummary, saveId?: string): boolean => {
  const [fileName] = foreign;
  if (failure && !conflicts.length) {
    reportFailure(failure, saveId);
    return false;
  }
  if (conflicts.length) publishSaveSyncNotice({ kind: "conflict", messageId: "ui.saveSync.skipped", saveId });
  else if (fileName) {
    publishSaveSyncNotice({ kind: "error", messageId: "ui.saveSync.unreadable", saveId, values: { fileName } });
  } else if (readSaveSyncNotice()?.saveId === saveId) publishSaveSyncNotice(null);
  return !(conflicts.length || fileName);
};

/** Syncs `items`, then asks about the ones where both copies changed. */
const syncAndAsk = async (
  items: readonly SyncItem[],
  { launch }: { launch?: boolean },
): Promise<SyncSummary | null> => {
  const run = (subset: readonly SyncItem[], options: SyncOptions) => {
    // A game start has one limit for the wait and every request. It starts again after the visitor answers.
    const deadline = launch ? AbortSignal.timeout(LAUNCH_TIMEOUT_MS) : undefined;
    return inTurn(async () => {
      const connection = openConnection(deadline);
      return connection ? syncItems(connection, subset, options) : null;
    }, deadline);
  };
  const summary = await run(items, { pull: true });
  if (!summary?.conflicts.length) return summary;
  const choice = await askSaveSyncChoice(summary.conflicts);
  if (choice === "later") return summary;
  const keys = new Set(summary.conflicts.map((conflict) => conflict.key));
  const settled = await run(
    items.filter((item) => keys.has(itemKey(item))),
    { keep: choice, pull: true },
  );
  if (!settled) return summary;
  return { conflicts: settled.conflicts, failure: summary.failure ?? settled.failure, foreign: summary.foreign };
};

const waiting = new Set<string>();

/** Sends a change made here. A change that is already queued is read once, when its turn comes. */
const queuePush = (item: SyncItem): Promise<void> => {
  const key = itemKey(item);
  if (waiting.has(key)) return Promise.resolve();
  waiting.add(key);
  return inTurn(async () => {
    waiting.delete(key);
    const connection = openConnection();
    if (connection) reportSummary(await syncItems(connection, [item], { pull: false }), item.saveId);
  }).catch((error) => reportFailure(error, item.saveId));
};

/** Keeps the server's copy of something removed here from being pulled back. */
const markDeleted = (item: SyncItem) => {
  const key = itemKey(item);
  return inTurn(async () => {
    const cursor = readSyncCursor(key);
    if (cursor) writeSyncCursor(key, { ...cursor, deleted: true });
  });
};

/** A save ID becomes a folder name, so only a ROM's SHA-1 or a shared save is sent. */
const isSyncedSaveId = (saveId: string) => isSharedSaveId(saveId) || /^[a-f0-9]{40}$/.test(saveId);

const handleSaveEvent = (event: EmulatorSaveSyncEvent) => {
  if (event.kind === "adopted" || event.kind === "sram-conflict") return;
  if (!(isSaveSyncEnabled() && isSyncedSaveId(event.gameId)) || pulling.has(event.gameId)) return;
  if (event.kind === "sram") void queuePush(sramItem(event.gameId, undefined));
  else if (event.kind === "state") {
    if (!isSharedSaveId(event.gameId)) void queuePush(stateItem(event.gameId, event.slot, undefined));
  } else if (event.kind === "sram-removed") void markDeleted(sramItem(event.gameId, undefined));
  else void markDeleted(stateItem(event.gameId, event.slot, undefined));
};

let settingsTimer: ReturnType<typeof setTimeout> | undefined;

const handleSettingsChange = () => {
  if (pullingSettings || !isSaveSyncEnabled()) return;
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => void queuePush(settingsItem()), SETTINGS_PUSH_DELAY_MS);
};

let stopObservers: (() => void) | null = null;

/** Watches for saves and settings changes. Safe to call again. */
const startRemoteSaveSync = (): void => {
  if (stopObservers) return;
  const stopSaves = registerEmulatorSaveSyncObserver(handleSaveEvent);
  const stopSettings = subscribeEmulatorSettings(handleSettingsChange);
  stopObservers = () => {
    stopSaves();
    stopSettings();
  };
};

const stopRemoteSaveSync = (): void => {
  stopObservers?.();
  stopObservers = null;
  clearTimeout(settingsTimer);
};

/** Waits for every queued send. */
const flushRemoteSaveSync = (): Promise<void> => inTurn(async () => undefined);

/**
 * Brings a game's saves and the settings up to date before its player mounts. An unreachable server does not stop
 * the game: what changed here is compared again at the next sync.
 */
const syncRemoteSavesOnLaunch = async ({
  saveId,
  core,
  name,
}: {
  saveId: string;
  core: string;
  name: string;
}): Promise<void> => {
  if (!isSaveSyncEnabled()) return;
  startRemoteSaveSync();
  try {
    await waitForPendingEmulatorSave();
    if (core === "psp") await capturePspMemoryStick();
    if (core === "dolphin") await captureGameCubeCards();
    const saves = isEmulatorSaveStorageEnabled() ? gameItems(saveId, { name, sram: coreSyncsSram(core) }) : [];
    if (core === "psp" && isEmulatorSaveStorageEnabled()) {
      // The launched game replaces the one that runs here, so that one MUST NOT hold back the pull. A player elsewhere
      // keeps its later saves as a conflicting copy.
      saves.unshift({ ...sramItem(PSP_MEMORY_STICK_ID, PSP_MEMORY_STICK_LABEL), replacesPlayer: true });
    }
    // Settings and the in-game save go first. A slow server then runs out of time on save states, not them.
    const summary = await syncAndAsk([settingsItem(), ...saves], { launch: true });
    if (summary) reportSummary(summary, saveId);
  } catch (error) {
    reportFailure(error, saveId);
  }
};

/** Syncs the settings and every game with a save on this device. */
const syncAllRemoteSaves = async (): Promise<void> => {
  if (!isSaveSyncEnabled()) return;
  startRemoteSaveSync();
  try {
    await waitForPendingEmulatorSave();
    await capturePspMemoryStick();
    await captureGameCubeCards();
    const items: SyncItem[] = [];
    if (isEmulatorSaveStorageEnabled()) {
      for (const saveId of [...(await listEmulatorSaveSha1s()), PS2_MEMORY_CARD_ID, PSP_MEMORY_STICK_ID]) {
        const record = await readEmulatorSave(saveId);
        if (record) items.push(...gameItems(saveId, { name: record.label, sram: true }));
      }
    }
    const summary = await syncAndAsk([settingsItem(), ...items], {});
    if (summary && reportSummary(summary)) {
      publishSaveSyncNotice({ kind: "synced", messageId: "ui.saveSync.synced" });
    }
  } catch (error) {
    reportFailure(error);
  }
};

export { flushRemoteSaveSync, startRemoteSaveSync, stopRemoteSaveSync, syncAllRemoteSaves, syncRemoteSavesOnLaunch };
