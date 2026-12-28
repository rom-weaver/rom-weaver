/**
 * The server a visitor set up in Settings for the remote library and saves. The address and user
 * name stay in local storage; the password stays in session storage, so it ends with the tab.
 */

import { createLogger } from "../logging.ts";
import type { RemoteSourceKind } from "./remote-directory.ts";
import { forgetRemoteKept } from "./remote-kept.ts";

const logger = createLogger("remote-server");
const SERVER_STORAGE_KEY = "rom-weaver-remote-server";
const PASSWORD_STORAGE_KEY = "rom-weaver-remote-server-password";
const SAVE_FOLDER_STORAGE_KEY = "rom-weaver-remote-save-folder";
const REMOTE_SOURCE_KINDS: readonly RemoteSourceKind[] = ["webdav", "http-index", "s3"];

type RemoteServer = { kind: RemoteSourceKind; rootUrl: string; username: string };

/** The settings row the Emulator opens Settings on. */
const REMOTE_SERVER_FIELD_ID = "remote-server-kind";
/** Fired by the Emulator; the app shell answers by opening Settings on the server. */
const OPEN_SETTINGS_EVENT = "rom-weaver-open-settings";

/** Lets the Emulator reread the server after Settings changes it. */
const listeners = new Set<() => void>();
let revision = 0;
const subscribeRemoteServer = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const readRemoteServerRevision = () => revision;

/** A whole HTTP(S) address without a sign-in in it. */
const isRemoteServerAddress = (value: string): boolean => {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !(url.username || url.password);
  } catch {
    return false;
  }
};

const isRemoteSourceKind = (value: unknown): value is RemoteSourceKind =>
  REMOTE_SOURCE_KINDS.some((kind) => kind === value);

const parseRemoteServer = (value: unknown): RemoteServer | null => {
  if (!value || typeof value !== "object") return null;
  const { kind, rootUrl, username } = value as Record<string, unknown>;
  if (!(isRemoteSourceKind(kind) && typeof rootUrl === "string" && typeof username === "string")) return null;
  return { kind, rootUrl, username };
};

/**
 * The server a self-hosted copy presets for its visitors, set by host-config/settings.js. A path such
 * as `/storage/` is on the app's own host: the storage built into the container.
 */
const readHostServer = (): RemoteServer | null => {
  const server = parseRemoteServer(globalThis.ROM_WEAVER_HOST_SERVER);
  if (!server) return null;
  const onThisHost = /^\/(?![/\\])/.test(server.rootUrl);
  const rootUrl = onThisHost ? new URL(server.rootUrl, window.location.origin).href : server.rootUrl;
  return isRemoteServerAddress(rootUrl) ? { ...server, rootUrl } : null;
};

/** The folder of the preset server that takes saves, until the visitor saves somewhere else. */
const readHostSaveFolder = (server: RemoteServer): string => {
  if (readHostServer()?.rootUrl !== server.rootUrl) return "";
  const { saveFolder } = globalThis.ROM_WEAVER_HOST_SERVER as { saveFolder?: unknown };
  return typeof saveFolder === "string" ? saveFolder : "";
};

/** The visitor's own choice wins, including forgetting the preset server. */
const readRemoteServer = (): RemoteServer | null => {
  try {
    const stored = localStorage.getItem(SERVER_STORAGE_KEY);
    return stored === null ? readHostServer() : parseRemoteServer(JSON.parse(stored));
  } catch (error) {
    logger.debug("saved server could not be read", { error: String(error) });
    return readHostServer();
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
  const preset = readHostServer();
  const isPreset =
    server?.kind === preset?.kind && server?.rootUrl === preset?.rootUrl && server?.username === preset?.username;
  try {
    // Nothing stored means "follow the preset", so a forgotten preset is stored as `null`.
    if (isPreset) localStorage.removeItem(SERVER_STORAGE_KEY);
    else localStorage.setItem(SERVER_STORAGE_KEY, JSON.stringify(server));
    if (!server) localStorage.removeItem(SAVE_FOLDER_STORAGE_KEY);
    if (server && password) sessionStorage.setItem(PASSWORD_STORAGE_KEY, password);
    else sessionStorage.removeItem(PASSWORD_STORAGE_KEY);
  } catch (error) {
    logger.debug("server could not be saved", { error: String(error) });
  }
  if (!server) forgetRemoteKept();
  revision += 1;
  for (const listener of listeners) listener();
};

/** Only WebDAV takes writes with the sign-in this app has. */
const canSaveToRemoteServer = (server: RemoteServer | null): boolean => server?.kind === "webdav";

/** The folder the last save went to on this server, or else the one the host takes saves in, or "". */
const readRemoteSaveFolder = (server: RemoteServer): string => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SAVE_FOLDER_STORAGE_KEY) ?? "null");
    if (stored && typeof stored === "object") {
      const { rootUrl, path } = stored as Record<string, unknown>;
      if (rootUrl === server.rootUrl && typeof path === "string") return path;
    }
  } catch (error) {
    logger.debug("save folder could not be read", { error: String(error) });
  }
  return readHostSaveFolder(server);
};

const rememberRemoteSaveFolder = (server: RemoteServer, path: string): void => {
  try {
    localStorage.setItem(SAVE_FOLDER_STORAGE_KEY, JSON.stringify({ path, rootUrl: server.rootUrl }));
  } catch (error) {
    logger.debug("save folder could not be saved", { error: String(error) });
  }
};

/** HTTP Basic, over UTF-8. An S3 bucket is read without signing, so it gets no header. */
const remoteAuthorization = (server: RemoteServer, password: string): string | undefined => {
  if (server.kind === "s3" || !(server.username || password)) return undefined;
  const bytes = new TextEncoder().encode(`${server.username}:${password}`);
  return `Basic ${btoa(String.fromCharCode(...bytes))}`;
};

export type { RemoteServer };
export {
  canSaveToRemoteServer,
  isRemoteServerAddress,
  isRemoteSourceKind,
  OPEN_SETTINGS_EVENT,
  REMOTE_SERVER_FIELD_ID,
  readRemotePassword,
  readRemoteSaveFolder,
  readRemoteServer,
  readRemoteServerRevision,
  rememberRemoteSaveFolder,
  remoteAuthorization,
  saveRemoteServer,
  subscribeRemoteServer,
};
