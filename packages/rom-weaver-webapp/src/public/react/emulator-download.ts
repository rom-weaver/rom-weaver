import { saveExportedFile } from "../../lib/remote/save-export.ts";
import { triggerBrowserDownload } from "../../platform/browser/browser-download.ts";

/** The file name without its last extension. */
const getFileStem = (fileName: string) => fileName.replace(/\.[^.]*$/, "");

/** Saves a copy of `data` as a file the person asked for. */
const downloadBytes = (data: Uint8Array, fileName: string, type = "application/octet-stream") =>
  triggerBrowserDownload(new Blob([new Uint8Array(data)], { type }), fileName, { interactive: true });

/** Exports a save or save state to the person's server, if one is set up. Otherwise it downloads. */
const exportSaveBytes = (data: Uint8Array, fileName: string) =>
  saveExportedFile(new Blob([new Uint8Array(data)], { type: "application/octet-stream" }), fileName);

export { downloadBytes, exportSaveBytes, getFileStem };
