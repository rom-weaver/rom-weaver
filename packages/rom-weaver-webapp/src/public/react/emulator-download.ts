import { triggerBrowserDownload } from "../../platform/browser/browser-download.ts";

/** The file name without its last extension. */
const getFileStem = (fileName: string) => fileName.replace(/\.[^.]*$/, "");

/** Saves a copy of `data` as a file the person asked for. */
const downloadBytes = (data: Uint8Array, fileName: string, type = "application/octet-stream") =>
  triggerBrowserDownload(new Blob([new Uint8Array(data)], { type }), fileName, { interactive: true });

export { downloadBytes, getFileStem };
