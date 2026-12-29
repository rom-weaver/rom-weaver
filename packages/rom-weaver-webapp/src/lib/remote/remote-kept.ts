/**
 * Remembers which kept ROM came from which server file, so playing that file again uses the copy on this device.
 * A record counts only while the server still reports the same size, and the same date or tag.
 */

import { createLogger } from "../logging.ts";
import type { RemoteEntry } from "./remote-directory.ts";

const logger = createLogger("remote-kept");
const STORAGE_KEY = "rom-weaver-remote-kept";
/** The oldest records go first, so the list cannot fill local storage. */
const MAX_RECORDS = 200;

type RemoteKeptRecord = { gameId: string; size: number; modifiedAt: number | null; etag: string | null };

const readRecords = (): Record<string, RemoteKeptRecord> => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    return stored && typeof stored === "object" ? (stored as Record<string, RemoteKeptRecord>) : {};
  } catch (error) {
    logger.debug("kept server files could not be read", { error: String(error) });
    return {};
  }
};

const rememberRemoteKept = (entry: RemoteEntry, gameId: string): void => {
  const { etag, modifiedAt, size, url } = entry;
  // With neither a date nor a tag, a changed file of the same size would look unchanged.
  if (size === null || (modifiedAt === null && etag === null)) return;
  const records = readRecords();
  delete records[url];
  records[url] = { etag, gameId, modifiedAt, size };
  try {
    const newest = Object.entries(records).slice(-MAX_RECORDS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(newest)));
  } catch (error) {
    logger.debug("kept server file could not be saved", { error: String(error) });
  }
};

/** The ID a server file was last kept under, while the server still reports the same file. */
const matchRecord = (records: Record<string, RemoteKeptRecord>, entry: RemoteEntry): string | undefined => {
  const record = records[entry.url];
  if (!record) return undefined;
  const unchanged = record.size === entry.size && record.modifiedAt === entry.modifiedAt && record.etag === entry.etag;
  return unchanged ? record.gameId : undefined;
};

const readRemoteKeptGameId = (entry: RemoteEntry) => matchRecord(readRecords(), entry);

/**
 * A lookup from a server file to its kept ROM, given the size of each kept ROM still there. Another file of the same
 * game can have taken the copy's place, so the sizes MUST match. The records are read once for each lookup made.
 */
const readRemoteKeptLookup = (keptSizes: ReadonlyMap<string, number>) => {
  const records = readRecords();
  return (entry: RemoteEntry): string | undefined => {
    const gameId = matchRecord(records, entry);
    return gameId && keptSizes.get(gameId) === entry.size ? gameId : undefined;
  };
};

const hasRemoteKeptRecords = () => Object.keys(readRecords()).length > 0;

/** For a server that the visitor forgot, whose addresses MUST NOT stay behind. */
const forgetRemoteKept = (): void => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    logger.debug("kept server files could not be forgotten", { error: String(error) });
  }
};

export { forgetRemoteKept, hasRemoteKeptRecords, readRemoteKeptGameId, readRemoteKeptLookup, rememberRemoteKept };
