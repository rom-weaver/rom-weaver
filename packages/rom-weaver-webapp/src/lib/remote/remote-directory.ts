/**
 * Folder listing for a remote ROM library, and writing a save to it over WebDAV. The browser
 * talks to the user's server directly, so the host MUST allow cross-origin resource sharing (CORS).
 */

import { createLogger } from "../logging.ts";
import { RemoteFetchError } from "./remote-file-fetch.ts";

const logger = createLogger("remote-directory");

/** Stops a server that keeps returning a continuation token. S3 returns up to 1000 keys per page. */
const MAX_S3_PAGES = 50;
/** Bounds a whole-server search, which reads every folder; a link loop ends at the depth. */
const MAX_TREE_S3_PAGES = 100;
const MAX_TREE_FOLDERS = 5000;
const MAX_TREE_FILES = 100_000;
const MAX_TREE_DEPTH = 16;
const TREE_CONCURRENCY = 4;

const PROPFIND_BODY =
  '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop>' +
  "<d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getetag/></d:prop></d:propfind>";

type RemoteSourceKind = "webdav" | "s3" | "http-index";

type RemoteSource = {
  kind: RemoteSourceKind;
  /** The WebDAV folder, the HTTP index folder, or the S3 bucket URL. */
  rootUrl: string;
  /** Sent as the `Authorization` header. Without it, requests are anonymous. */
  authorization?: string;
};

type RemoteEntry = {
  kind: "file" | "folder";
  name: string;
  /** Decoded path below the root. A folder path ends with `/`. */
  path: string;
  url: string;
  size: number | null;
  modifiedAt: number | null;
  etag: string | null;
};

type EntryDetails = Pick<RemoteEntry, "size" | "modifiedAt" | "etag">;

const NO_DETAILS: EntryDetails = { etag: null, modifiedAt: null, size: null };

const parseRootUrl = (rootUrl: string): URL => {
  const url = new URL(rootUrl);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("The server address must use HTTP(S).");
  if (url.username || url.password) throw new Error("Enter the user name and password apart from the address.");
  url.search = "";
  url.hash = "";
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url;
};

const decodeSegment = (segment: string): string | null => {
  try {
    const decoded = decodeURIComponent(segment);
    return decoded === "" || decoded === "." || decoded === ".." || /[/\\]/.test(decoded) ? null : decoded;
  } catch {
    return null;
  }
};

/**
 * Decoded segments of `url` below `root`, or null when it is not below it. Entries stay under the root,
 * so a listing cannot point later authorized requests at another host or folder.
 */
const segmentsBelow = (root: URL, url: URL): string[] | null => {
  if (url.origin !== root.origin) return null;
  const rootSegments = root.pathname.split("/").filter(Boolean).map(decodeSegment);
  const segments = url.pathname.split("/").filter(Boolean).map(decodeSegment);
  if (segments.length < rootSegments.length) return null;
  if (rootSegments.some((segment, index) => segment === null || segments[index] !== segment)) return null;
  const rest = segments.slice(rootSegments.length);
  return rest.every((segment): segment is string => segment !== null) ? rest : null;
};

const entryUrl = (root: URL, path: string): string =>
  new URL(path.split("/").map(encodeURIComponent).join("/"), root).href;

const createEntry = (root: URL, segments: string[], folder: boolean, details: EntryDetails): RemoteEntry => {
  const path = `${segments.join("/")}${folder ? "/" : ""}`;
  return {
    ...details,
    kind: folder ? "folder" : "file",
    name: segments.at(-1) ?? "",
    path,
    url: entryUrl(root, path),
  };
};

/** Keeps the direct children of `folder` that a WebDAV or HTTP index response names. */
const childEntry = (
  root: URL,
  folder: URL,
  { details, href, isFolder }: { details: EntryDetails; href: string; isFolder: boolean },
): RemoteEntry | null => {
  let url: URL;
  try {
    url = new URL(href, folder);
  } catch {
    return null;
  }
  if (url.search || url.hash) return null;
  const below = segmentsBelow(folder, url);
  const segments = segmentsBelow(root, url);
  if (below?.length !== 1 || !segments) return null;
  return createEntry(root, segments, isFolder, details);
};

const readNumber = (value: string | null | undefined): number | null => {
  const parsed = value ? Number(value) : Number.NaN;
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
};

const readDate = (value: string | null | undefined): number | null => {
  const parsed = value ? Date.parse(value) : Number.NaN;
  return Number.isNaN(parsed) ? null : parsed;
};

const request = async (
  source: RemoteSource,
  url: URL,
  init: RequestInit,
  { signal, action = "listing" }: { signal?: AbortSignal; action?: "listing" | "upload" } = {},
) => {
  const headers = new Headers(init.headers);
  if (source.authorization) headers.set("Authorization", source.authorization);
  try {
    const response = await fetch(url, {
      ...init,
      cache: "no-store",
      credentials: "omit",
      headers,
      mode: "cors",
      signal,
    });
    if (!response.ok) {
      throw new RemoteFetchError("http", url.href, `${action} failed with HTTP ${response.status}`, response.status);
    }
    return { status: response.status, text: await response.text(), url: response.url || url.href };
  } catch (error) {
    if (error instanceof RemoteFetchError) throw error;
    if (signal?.aborted) throw new RemoteFetchError("aborted", url.href, `${action} aborted`);
    throw new RemoteFetchError(
      "blocked",
      url.href,
      `the host did not allow the ${action} (CORS or network failure): ${String(error)}`,
    );
  }
};

const parseXml = (text: string, url: URL, rootName: string): Document => {
  const document = new DOMParser().parseFromString(text, "application/xml");
  if (document.documentElement?.localName !== rootName) {
    throw new RemoteFetchError("http", url.href, "the server did not return a folder listing");
  }
  return document;
};

// Matched by hand: happy-dom's `getElementsByTagNameNS` finds nothing in parsed XML.
const davElements = (parent: Element | Document, name: string): Element[] =>
  Array.from(parent.getElementsByTagName("*")).filter(
    (element) => element.localName === name && element.namespaceURI === "DAV:",
  );

const davText = (element: Element, name: string): string | null =>
  davElements(element, name)[0]?.textContent?.trim() || null;

const listWebDav = async (source: RemoteSource, root: URL, folder: URL, signal?: AbortSignal) => {
  const response = await request(
    source,
    folder,
    { body: PROPFIND_BODY, headers: { "Content-Type": "application/xml", Depth: "1" }, method: "PROPFIND" },
    { signal },
  );
  const document = parseXml(response.text, folder, "multistatus");
  return davElements(document, "response").map((element) => {
    const href = davText(element, "href");
    if (!href) return null;
    return childEntry(root, folder, {
      details: {
        etag: davText(element, "getetag"),
        modifiedAt: readDate(davText(element, "getlastmodified")),
        size: readNumber(davText(element, "getcontentlength")),
      },
      href,
      isFolder: davElements(element, "collection").length > 0,
    });
  });
};

const listHttpIndex = async (source: RemoteSource, root: URL, folder: URL, signal?: AbortSignal) => {
  const response = await request(source, folder, { headers: { Accept: "text/html" } }, { signal });
  const document = new DOMParser().parseFromString(response.text, "text/html");
  return Array.from(document.querySelectorAll("a[href]"), (anchor) => {
    const href = anchor.getAttribute("href") ?? "";
    return childEntry(root, folder, { details: NO_DETAILS, href, isFolder: href.endsWith("/") });
  });
};

const xmlText = (element: Element | Document, name: string): string | null =>
  element.getElementsByTagName(name)[0]?.textContent || null;

const s3Entry = (
  root: URL,
  prefix: string,
  { details, folder, key }: { details: EntryDetails; folder: boolean; key: string },
) => {
  if (!key.startsWith(prefix)) return null;
  const rest = key.slice(prefix.length);
  const name = folder ? rest.replace(/\/$/, "") : rest;
  if (!name || name === "." || name === ".." || /[/\\]/.test(name)) return null;
  return createEntry(root, [...prefix.split("/").filter(Boolean), name], folder, details);
};

/**
 * Lists a bucket's keys with unsigned `ListObjectsV2` requests; `onPage` gets each page and can end the listing by
 * returning false, and the result is false when the listing was cut off.
 */
const readS3Pages = async (
  source: RemoteSource,
  root: URL,
  {
    delimiter,
    maxPages,
    onPage,
    prefix,
    signal,
  }: {
    prefix: string;
    delimiter?: string;
    maxPages: number;
    onPage: (document: Document) => boolean;
    signal?: AbortSignal;
  },
): Promise<boolean> => {
  let token: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const url = new URL(root);
    url.searchParams.set("list-type", "2");
    if (delimiter) url.searchParams.set("delimiter", delimiter);
    if (prefix) url.searchParams.set("prefix", prefix);
    if (token) url.searchParams.set("continuation-token", token);
    const response = await request(source, url, {}, { signal });
    const document = parseXml(response.text, url, "ListBucketResult");
    const wanted = onPage(document);
    if (xmlText(document, "IsTruncated") !== "true") return true;
    token = xmlText(document, "NextContinuationToken");
    if (!(token && wanted)) break;
  }
  return false;
};

const s3Details = (element: Element): EntryDetails => ({
  etag: xmlText(element, "ETag"),
  modifiedAt: readDate(xmlText(element, "LastModified")),
  size: readNumber(xmlText(element, "Size")),
});

const listS3 = async (source: RemoteSource, root: URL, prefix: string, signal?: AbortSignal) => {
  const entries: (RemoteEntry | null)[] = [];
  const complete = await readS3Pages(source, root, {
    delimiter: "/",
    maxPages: MAX_S3_PAGES,
    onPage: (document) => {
      for (const element of Array.from(document.getElementsByTagName("CommonPrefixes"))) {
        entries.push(
          s3Entry(root, prefix, { details: NO_DETAILS, folder: true, key: xmlText(element, "Prefix") ?? "" }),
        );
      }
      for (const element of Array.from(document.getElementsByTagName("Contents"))) {
        entries.push(
          s3Entry(root, prefix, { details: s3Details(element), folder: false, key: xmlText(element, "Key") ?? "" }),
        );
      }
      return true;
    },
    prefix,
    signal,
  });
  if (complete) return entries;
  throw new RemoteFetchError("http", root.href, "the folder listing did not end");
};

/** The URL of a folder below the root. `path` is "" for the root, or a folder entry's `path`. */
const folderLocation = (rootUrl: string, path: string) => {
  const root = parseRootUrl(rootUrl);
  const segments = path.split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === "..")) throw new Error("Invalid folder path.");
  const prefix = segments.length ? `${segments.join("/")}/` : "";
  return { folder: new URL(entryUrl(root, prefix)), prefix, root };
};

/** A name the server stores as one file in the folder. It can never climb out of that folder. */
const toRemoteFileName = (name: string): string => {
  const cleaned = name.replace(/[/\\]/g, "-").trim();
  return cleaned === "" || cleaned === "." || cleaned === ".." ? "save.bin" : cleaned;
};

/** Writes one file into a WebDAV folder, replacing a file of the same name. */
const writeRemoteFile = async (
  source: RemoteSource,
  { path, name, data }: { path: string; name: string; data: Blob },
  signal?: AbortSignal,
): Promise<void> => {
  if (source.kind !== "webdav") throw new Error("Only a WebDAV server can be written to.");
  const { folder } = folderLocation(source.rootUrl, path);
  const url = new URL(encodeURIComponent(toRemoteFileName(name)), folder);
  logger.debug("writing remote file", { bytes: data.size, path });
  await request(
    source,
    url,
    { body: data, headers: { "Content-Type": "application/octet-stream" }, method: "PUT" },
    { action: "upload", signal },
  );
};

/** The bytes of one file, or null when the server has none. */
const readRemoteFile = async (
  source: RemoteSource,
  url: string,
  { maxBytes, signal }: { maxBytes: number; signal?: AbortSignal },
): Promise<Uint8Array | null> => {
  const headers = new Headers();
  if (source.authorization) headers.set("Authorization", source.authorization);
  try {
    const response = await fetch(url, { cache: "no-store", credentials: "omit", headers, mode: "cors", signal });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new RemoteFetchError("http", url, `download failed with HTTP ${response.status}`, response.status);
    }
    const tooLarge = () => new RemoteFetchError("too-large", url, "the file on the server is too large");
    if (Number(response.headers.get("Content-Length")) > maxBytes) throw tooLarge();
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw tooLarge();
    return bytes;
  } catch (error) {
    if (error instanceof RemoteFetchError) throw error;
    if (signal?.aborted) throw new RemoteFetchError("aborted", url, "download aborted");
    throw new RemoteFetchError("blocked", url, `the host did not allow the download: ${String(error)}`);
  }
};

/**
 * Makes each missing folder of `path`. A server answers 405 for a folder that is there, and some allow only `PUT`,
 * so a refusal is left to the write that follows.
 */
const makeRemoteFolders = async (source: RemoteSource, path: string, signal?: AbortSignal): Promise<void> => {
  if (source.kind !== "webdav") throw new Error("Only a WebDAV server can be written to.");
  const segments = path.split("/").filter(Boolean);
  for (let depth = 1; depth <= segments.length; depth += 1) {
    const { folder } = folderLocation(source.rootUrl, segments.slice(0, depth).join("/"));
    try {
      await request(source, folder, { method: "MKCOL" }, { action: "upload", signal });
    } catch (error) {
      logger.debug("folder was not made", { error: String(error) });
    }
  }
};

/** List one folder, folders first. `path` is "" for the root, or a folder entry's `path`. */
const listRemoteFolder = async (source: RemoteSource, path = "", signal?: AbortSignal): Promise<RemoteEntry[]> => {
  const { folder, prefix, root } = folderLocation(source.rootUrl, path);
  logger.debug("listing remote folder", { kind: source.kind, path: prefix });
  const found =
    source.kind === "s3"
      ? await listS3(source, root, prefix, signal)
      : await (source.kind === "webdav" ? listWebDav : listHttpIndex)(source, root, folder, signal);
  const unique = new Map<string, RemoteEntry>();
  for (const entry of found) if (entry) unique.set(entry.path, entry);
  return [...unique.values()].sort(
    (a, b) => Number(a.kind === "file") - Number(b.kind === "file") || a.name.localeCompare(b.name),
  );
};

type RemoteTree = {
  files: RemoteEntry[];
  /** Folders that were read. */
  folders: number;
  /** Folders the server would not list, left out of the search. */
  skipped: number;
  /** A bound above stopped the search, so files are missing. */
  truncated: boolean;
};

type RemoteTreeOptions = {
  signal?: AbortSignal;
  onProgress?: (progress: { folders: number; files: number }) => void;
};

/** A bucket lists every key at once, so it needs no walk; a key ending in `/` only marks a folder. */
const listS3Tree = async (
  source: RemoteSource,
  root: URL,
  { onProgress, signal }: RemoteTreeOptions,
): Promise<RemoteTree> => {
  const files: RemoteEntry[] = [];
  const folders = new Set<string>();
  const addKey = (element: Element) => {
    const segments = (xmlText(element, "Key") ?? "").split("/");
    if (segments.some((segment) => !segment || segment === "." || segment === ".." || segment.includes("\\"))) return;
    files.push(createEntry(root, segments, false, s3Details(element)));
    if (segments.length > 1) folders.add(segments.slice(0, -1).join("/"));
  };
  const complete = await readS3Pages(source, root, {
    maxPages: MAX_TREE_S3_PAGES,
    onPage: (document) => {
      for (const element of Array.from(document.getElementsByTagName("Contents"))) addKey(element);
      onProgress?.({ files: files.length, folders: folders.size });
      return files.length < MAX_TREE_FILES;
    },
    prefix: "",
    signal,
  });
  return { files, folders: folders.size, skipped: 0, truncated: !complete };
};

/** Ends a search: the visitor cancelled it, or a sign-in every folder needs was refused. */
const endsSearch = (error: unknown, signal?: AbortSignal) =>
  signal?.aborted || !(error instanceof RemoteFetchError) || error.status === 401;

/** WebDAV and web folders list one folder per request, so a few requests run in parallel. */
const walkFolders = async (
  source: RemoteSource,
  _root: URL,
  { onProgress, signal }: RemoteTreeOptions,
): Promise<RemoteTree> => {
  const tree: RemoteTree = { files: [], folders: 0, skipped: 0, truncated: false };
  const queue = [""];
  const queued = new Set(queue);
  const enqueue = (path: string) => {
    if (queued.has(path)) return;
    if (queued.size >= MAX_TREE_FOLDERS || path.split("/").length - 1 > MAX_TREE_DEPTH) {
      tree.truncated = true;
      return;
    }
    queued.add(path);
    queue.push(path);
  };
  const read = async (path: string) => {
    try {
      const entries = await listRemoteFolder(source, path, signal);
      tree.folders += 1;
      for (const entry of entries) {
        if (entry.kind === "folder") enqueue(entry.path);
        else if (tree.files.length < MAX_TREE_FILES) tree.files.push(entry);
        else tree.truncated = true;
      }
    } catch (error) {
      // The first folder has to answer. A later one that does not leaves the rest searchable, unless the sign-in is
      // refused (401), which ends the search.
      if (!path || endsSearch(error, signal)) throw error;
      logger.debug("folder left out of the search", { error: String(error), path });
      tree.skipped += 1;
    }
    onProgress?.({ files: tree.files.length, folders: tree.folders });
  };
  await read(queue.shift() ?? "");
  const running = new Set<Promise<void>>();
  while (queue.length || running.size) {
    while (queue.length && running.size < TREE_CONCURRENCY && tree.files.length < MAX_TREE_FILES) {
      const task: Promise<void> = read(queue.shift() as string).finally(() => running.delete(task));
      running.add(task);
    }
    if (!running.size) break;
    await Promise.race(running);
  }
  if (queue.length) tree.truncated = true;
  return tree;
};

/** Every file below the root, for a search of the whole server. */
const listRemoteFiles = async (source: RemoteSource, options: RemoteTreeOptions = {}): Promise<RemoteTree> => {
  const root = parseRootUrl(source.rootUrl);
  logger.debug("listing every remote folder", { kind: source.kind });
  const tree = await (source.kind === "s3" ? listS3Tree : walkFolders)(source, root, options);
  const unique = new Map(tree.files.map((file) => [file.path, file]));
  return { ...tree, files: [...unique.values()].sort((a, b) => a.name.localeCompare(b.name)) };
};

export type { RemoteEntry, RemoteSourceKind };
export { listRemoteFiles, listRemoteFolder, makeRemoteFolders, readRemoteFile, toRemoteFileName, writeRemoteFile };
