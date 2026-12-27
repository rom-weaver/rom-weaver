/**
 * The server a visitor connected for the remote library. The address and user name
 * stay in local storage; the password stays in session storage, so it ends with the tab.
 */

import { createLogger } from "../logging.ts";
import type { RemoteSourceKind } from "./remote-directory.ts";

const logger = createLogger("remote-server");
const SERVER_STORAGE_KEY = "rom-weaver-remote-server";
const PASSWORD_STORAGE_KEY = "rom-weaver-remote-server-password";
const REMOTE_SOURCE_KINDS: readonly RemoteSourceKind[] = ["webdav", "http-index", "s3"];

type RemoteServer = { kind: RemoteSourceKind; rootUrl: string; username: string };

const isRemoteSourceKind = (value: unknown): value is RemoteSourceKind =>
  REMOTE_SOURCE_KINDS.some((kind) => kind === value);

const readRemoteServer = (): RemoteServer | null => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SERVER_STORAGE_KEY) ?? "null");
    if (!stored || typeof stored !== "object") return null;
    const { kind, rootUrl, username } = stored as Record<string, unknown>;
    if (!(isRemoteSourceKind(kind) && typeof rootUrl === "string" && typeof username === "string")) return null;
    return { kind, rootUrl, username };
  } catch (error) {
    logger.debug("saved server could not be read", { error: String(error) });
    return null;
  }
};

const readRemotePassword = (): string => {
  try {
    return sessionStorage.getItem(PASSWORD_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
};

/** Storage can be blocked, which costs only the remembering. */
const saveRemoteServer = (server: RemoteServer | null, password = ""): void => {
  try {
    if (server) localStorage.setItem(SERVER_STORAGE_KEY, JSON.stringify(server));
    else localStorage.removeItem(SERVER_STORAGE_KEY);
    if (server && password) sessionStorage.setItem(PASSWORD_STORAGE_KEY, password);
    else sessionStorage.removeItem(PASSWORD_STORAGE_KEY);
  } catch (error) {
    logger.debug("server could not be saved", { error: String(error) });
  }
};

/** HTTP Basic, over UTF-8. An S3 bucket is read without signing, so it gets no header. */
const remoteAuthorization = (server: RemoteServer, password: string): string | undefined => {
  if (server.kind === "s3" || !(server.username || password)) return undefined;
  const bytes = new TextEncoder().encode(`${server.username}:${password}`);
  return `Basic ${btoa(String.fromCharCode(...bytes))}`;
};

export type { RemoteServer };
export { isRemoteSourceKind, readRemotePassword, readRemoteServer, remoteAuthorization, saveRemoteServer };
