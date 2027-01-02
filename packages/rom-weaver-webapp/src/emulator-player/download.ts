/** Fetches the player's files and unpacks the archives among them. */

type DownloadedFile = { bytes: Uint8Array<ArrayBuffer>; filename: string };
type Download = { data: { files: DownloadedFile[] }; headers: Record<string, never> };
/** Gets the text to add to the loading label, such as " 42%". */
type ProgressListener = (suffix: string, step: "decompressing" | "downloading") => void;
type FileListener = (filename: string, bytes: Uint8Array<ArrayBuffer>) => void;
type ArchiveKind = "7z" | "zip";

/** A server that has not answered by then is taken for dead. The file itself can take as long as it needs. */
const ANSWER_LIMIT_MS = 30_000;
const FALLBACK_FILE_NAME = "downloaded.bin";
/** The name of a file that turns out not to be an archive. */
const NOT_AN_ARCHIVE = "!!notCompressedData";

const percentText = (done: number, total: number) => ` ${Math.floor((done / total) * 100)}%`;

const readBody = async (response: Response, onProgress?: ProgressListener): Promise<Uint8Array<ArrayBuffer>> => {
  const total = Number(response.headers.get("Content-Length"));
  if (!(onProgress && total && response.body)) return new Uint8Array(await response.arrayBuffer());
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  const reader = response.body.getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    parts.push(part.value);
    received += part.value.length;
    // A compressed answer can hold more bytes than its length says.
    onProgress(percentText(Math.min(received, total), total), "downloading");
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
};

const fetchFromServer = async (url: string, onProgress?: ProgressListener): Promise<DownloadedFile> => {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, ANSWER_LIMIT_MS);
  let response: Response;
  try {
    onProgress?.("", "downloading");
    response = await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const named = /filename="?([^";]+)"?/.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
  const filename = named ?? (url.split("/").pop() || FALLBACK_FILE_NAME);
  return { bytes: await readBody(response, onProgress), filename };
};

/** The page can answer the request for the game itself, and keeps track of the exact buffer it gave. */
const fetchFromPage = async (url: string): Promise<DownloadedFile> => {
  const response = await fetch(url);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (url.startsWith("blob:")) URL.revokeObjectURL(url);
  return { bytes, filename: url.split("/").pop() || FALLBACK_FILE_NAME };
};

const isOnServer = (url: string): boolean => /^https?:/.test(new URL(url, document.baseURI).protocol);

const fetchFile = (url: string, onProgress?: ProgressListener): Promise<DownloadedFile> =>
  isOnServer(url) ? fetchFromServer(url, onProgress) : fetchFromPage(url);

const hasArchiveExtension = (filename: string): boolean => /\.(7z|zip)$/i.test(filename);

const ARCHIVE_SIGNATURES: Readonly<Record<ArchiveKind, readonly number[]>> = {
  "7z": [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c],
  zip: [0x50, 0x4b, 0x03, 0x04],
};

const archiveKind = (bytes: Uint8Array): ArchiveKind | null => {
  for (const kind of ["7z", "zip"] as const) {
    if (ARCHIVE_SIGNATURES[kind].every((byte, index) => bytes[index] === byte)) return kind;
  }
  return null;
};

/** What the unpacking workers send. `t` is 4 for progress, 2 for a file and 1 at the end. */
type UnpackMessage =
  | { current: number; t: 4; total: number }
  | { data: ArrayBuffer | Uint8Array<ArrayBuffer>; file: string; t: 2 }
  | { t: 1 };

type UnpackListeners = { onFile: FileListener; onProgress: (suffix: string) => void };

const unpackInWorker = (worker: Worker, bytes: Uint8Array, { onFile, onProgress }: UnpackListeners): Promise<void> =>
  new Promise((resolve, reject) => {
    worker.onerror = (event) => {
      reject(new Error(event.message || "The archive could not be unpacked"));
    };
    worker.onmessage = ({ data }: MessageEvent<UnpackMessage | undefined>) => {
      if (data?.t === 4 && data.total > 0) onProgress(percentText(data.current, data.total));
      else if (data?.t === 2)
        onFile(data.file, data.data instanceof Uint8Array ? data.data : new Uint8Array(data.data));
      else if (data?.t === 1) resolve();
    };
    worker.postMessage(bytes);
  });

export type { Download, DownloadedFile, FileListener, ProgressListener };
export { archiveKind, fetchFile, hasArchiveExtension, NOT_AN_ARCHIVE, unpackInWorker };
