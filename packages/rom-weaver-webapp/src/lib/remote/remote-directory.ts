/**
 * Folder listing for a remote ROM library, and writing a save to it over WebDAV. The browser
 * talks to the user's server directly, so the host must allow CORS. Entries stay under the configured root,
 * so a listing cannot point later authorized requests at another host or folder.
 */

import { createLogger } from "../logging.ts";
import { RemoteFetchError } from "./remote-file-fetch.ts";

const logger = createLogger("remote-directory");

/** Stops a server that keeps returning a continuation token. S3 returns up to 1000 keys per page. */
const MAX_S3_PAGES = 50;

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

/** Decoded segments of `url` below `root`, or null when it is not below it. */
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
  href: string,
  isFolder: boolean,
  details: EntryDetails,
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
  signal?: AbortSignal,
  action: "listing" | "upload" = "listing",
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
    signal,
  );
  const document = parseXml(response.text, folder, "multistatus");
  return davElements(document, "response").map((element) => {
    const href = davText(element, "href");
    if (!href) return null;
    return childEntry(root, folder, href, davElements(element, "collection").length > 0, {
      etag: davText(element, "getetag"),
      modifiedAt: readDate(davText(element, "getlastmodified")),
      size: readNumber(davText(element, "getcontentlength")),
    });
  });
};

const listHttpIndex = async (source: RemoteSource, root: URL, folder: URL, signal?: AbortSignal) => {
  const response = await request(source, folder, { headers: { Accept: "text/html" } }, signal);
  const document = new DOMParser().parseFromString(response.text, "text/html");
  return Array.from(document.querySelectorAll("a[href]"), (anchor) => {
    const href = anchor.getAttribute("href") ?? "";
    return childEntry(root, folder, href, href.endsWith("/"), NO_DETAILS);
  });
};

const xmlText = (element: Element | Document, name: string): string | null =>
  element.getElementsByTagName(name)[0]?.textContent || null;

const s3Entry = (root: URL, prefix: string, key: string, folder: boolean, details: EntryDetails) => {
  if (!key.startsWith(prefix)) return null;
  const rest = key.slice(prefix.length);
  const name = folder ? rest.replace(/\/$/, "") : rest;
  if (!name || name === "." || name === ".." || /[/\\]/.test(name)) return null;
  return createEntry(root, [...prefix.split("/").filter(Boolean), name], folder, details);
};

/** `ListObjectsV2` against a bucket that allows the request; requests are not signed. */
const listS3 = async (source: RemoteSource, root: URL, prefix: string, signal?: AbortSignal) => {
  const entries: (RemoteEntry | null)[] = [];
  let token: string | null = null;
  for (let page = 0; page < MAX_S3_PAGES; page += 1) {
    const url = new URL(root);
    url.searchParams.set("list-type", "2");
    url.searchParams.set("delimiter", "/");
    if (prefix) url.searchParams.set("prefix", prefix);
    if (token) url.searchParams.set("continuation-token", token);
    const response = await request(source, url, {}, signal);
    const document = parseXml(response.text, url, "ListBucketResult");
    for (const element of Array.from(document.getElementsByTagName("CommonPrefixes"))) {
      entries.push(s3Entry(root, prefix, xmlText(element, "Prefix") ?? "", true, NO_DETAILS));
    }
    for (const element of Array.from(document.getElementsByTagName("Contents"))) {
      entries.push(
        s3Entry(root, prefix, xmlText(element, "Key") ?? "", false, {
          etag: xmlText(element, "ETag"),
          modifiedAt: readDate(xmlText(element, "LastModified")),
          size: readNumber(xmlText(element, "Size")),
        }),
      );
    }
    if (xmlText(document, "IsTruncated") !== "true") return entries;
    token = xmlText(document, "NextContinuationToken");
    if (!token) break;
  }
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

/** A name the server stores as one file in the folder, so it can never climb out of it. */
const toRemoteFileName = (name: string): string => {
  const cleaned = name.replace(/[/\\]/g, "-").trim();
  return cleaned === "" || cleaned === "." || cleaned === ".." ? "save.bin" : cleaned;
};

/** Writes one file into a WebDAV folder, replacing a file of the same name. */
const writeRemoteFile = async (
  source: RemoteSource,
  path: string,
  name: string,
  data: Blob,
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
    signal,
    "upload",
  );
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

export type { RemoteEntry, RemoteSourceKind };
export { listRemoteFolder, toRemoteFileName, writeRemoteFile };
