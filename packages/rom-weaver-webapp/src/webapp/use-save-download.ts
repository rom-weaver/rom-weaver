import { useCallback, useState } from "react";
import type { BrowserSaveConvertInput } from "../platform/browser/browser-save-convert-api.ts";
import { triggerBrowserDownload } from "../platform/browser/browser-download.ts";
import { useRomWeaverSettings } from "../public/react/settings-context.tsx";
import { readRuntimeOutputBlob } from "../storage/vfs/runtime-output.ts";
import type { PublicOutput } from "../types/workflow-runtime-types.ts";
import { packSaveFiles } from "./pack-save-files.ts";
import { convertedExtension } from "./save-convert-options.ts";
import { type KeptOutput, useKeptZip } from "./use-kept-zip.ts";

export type SaveCompression = "none" | "zip" | "7z";

type SaveDownloadInput = {
  compression: SaveCompression;
  /** Writes the save in another layout. Without it, the download is the edited save as written. */
  conversion?: Omit<BrowserSaveConvertInput, "baseName" | "files" | "signal"> & { extension: string };
  /** The saved file's name without its extension; it also names the archive. */
  outputName: string;
  /** The edited save's own name, inside an archive or as the conversion's source. */
  saveName: string;
};

const fileOutput = (file: File): KeptOutput => ({
  dispose: async () => undefined,
  fileName: file.name,
  saveAs: async (options) => {
    await triggerBrowserDownload(file, options?.fileName ?? file.name, { interactive: options?.interactive });
  },
  size: file.size,
});

/**
 * Prepares an edited save for download, converted to another layout or packed into a ZIP or 7z when one is chosen.
 * `publish` writes the file and saves once without a tap. `download` is a second tap that saves again.
 * An installed iOS web app needs a fresh tap for its share sheet (#1893).
 */
export function useSaveDownload({ compression, conversion, outputName, saveName }: SaveDownloadInput) {
  const settings = useRomWeaverSettings();
  const { disposeZip: freeZip, keptZip, saveKeptZip, writeZip, zipAbortRef } = useKeptZip<KeptOutput>();
  const [warnings, setWarnings] = useState<string[]>([]);

  /** Frees the kept archive and stops one still being packed. */
  const disposeZip = useCallback(() => {
    zipAbortRef.current?.abort();
    setWarnings([]);
    freeZip();
  }, [freeZip, zipAbortRef]);

  const convertSave = async (save: File, signal: AbortSignal): Promise<File[]> => {
    if (!conversion) return [save];
    const { extension, ...options } = conversion;
    const { convertSaves } = await import("../platform/browser/browser-save-convert-api.ts");
    const converted = await convertSaves({ ...options, baseName: outputName, files: [save], signal });
    if (signal.aborted) return [];
    setWarnings(converted.warnings);
    const [single, ...others] = converted.files;
    if (!single || others.length) return converted.files;
    const singleName = `${outputName}.${convertedExtension(single, conversion.format, extension)}`;
    return [new File([single], singleName, { type: single.type })];
  };

  const packageSave = async (written: PublicOutput, signal: AbortSignal): Promise<KeptOutput> => {
    const save = new File([await readRuntimeOutputBlob(written)], saveName, { type: "application/octet-stream" });
    const files = await convertSave(save, signal);
    const [single, ...others] = files;
    if (single && !others.length && compression === "none") return fileOutput(single);
    // A card can hold several saves, and one download holds them all.
    return packSaveFiles(files, { compression: compression === "none" ? "zip" : compression, outputName, settings });
  };

  const isPackaged = compression !== "none" || conversion !== undefined;

  const publish = async (written: PublicOutput) => {
    if (!isPackaged) {
      await written.saveAs();
      return;
    }
    await writeZip({ write: (signal) => packageSave(written, signal) });
  };

  /** What the Download tap saves: the written save, or its archive once packed. */
  const download = (written: PublicOutput) => saveKeptZip(isPackaged ? (keptZip ?? written) : written);

  return {
    disposeZip,
    download,
    isReady: !isPackaged || keptZip !== null,
    keptName: keptZip?.fileName,
    publish,
    warnings,
  };
}
