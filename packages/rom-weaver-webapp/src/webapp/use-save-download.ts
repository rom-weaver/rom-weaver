import { useCallback, useRef, useState } from "react";
import type { BrowserSaveConvertInput } from "../platform/browser/browser-save-convert-api.ts";
import { saveExportedFile, savesToServer } from "../lib/remote/save-export.ts";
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

/** Told whether each export reached the server or the device. */
type Delivery = (delivered: boolean) => void;

const fileOutput = (file: File, onDelivery: Delivery): KeptOutput => ({
  dispose: async () => undefined,
  fileName: file.name,
  saveAs: async (options) => {
    const interactive = options?.interactive;
    onDelivery(await saveExportedFile(file, options?.fileName ?? file.name, { interactive }));
  },
  size: file.size,
});

/** A written output that goes to the server when one is set up, and downloads as usual otherwise. */
const routedOutput = (output: KeptOutput | PublicOutput, onDelivery: Delivery): KeptOutput => ({
  dispose: () => output.dispose(),
  fileName: output.fileName,
  prepareDownload: output.prepareDownload && (async () => output.prepareDownload?.()),
  saveAs: async (options) => {
    // Read the server before any await: an iOS download MUST keep its tap.
    if (!savesToServer()) {
      await (options ? output.saveAs(options) : output.saveAs());
      onDelivery(true);
      return;
    }
    const blob = await readRuntimeOutputBlob(output as PublicOutput);
    onDelivery(await saveExportedFile(blob, options?.fileName ?? output.fileName));
  },
  size: output.size,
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
  const deliveredRef = useRef(true);
  const onDelivery = useCallback((delivered: boolean) => {
    deliveredRef.current = delivered;
  }, []);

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
    if (single && !others.length && compression === "none") return fileOutput(single, onDelivery);
    // A card can hold several saves, and one download holds them all.
    const packed = await packSaveFiles(files, {
      compression: compression === "none" ? "zip" : compression,
      outputName,
      settings,
    });
    return routedOutput(packed, onDelivery);
  };

  const isPackaged = compression !== "none" || conversion !== undefined;

  /** Both resolve to false when the person closed the server choice without saving. */
  const publish = async (written: PublicOutput): Promise<boolean> => {
    deliveredRef.current = true;
    if (isPackaged) await writeZip({ write: (signal) => packageSave(written, signal) });
    else await routedOutput(written, onDelivery).saveAs();
    return deliveredRef.current;
  };

  /** What the Download tap saves: the written save, or its archive once packed. */
  const download = async (written: PublicOutput): Promise<boolean> => {
    deliveredRef.current = true;
    const kept = isPackaged ? keptZip : null;
    await saveKeptZip(kept ?? routedOutput(written, onDelivery));
    return deliveredRef.current;
  };

  return {
    disposeZip,
    download,
    isReady: !isPackaged || keptZip !== null,
    keptName: keptZip?.fileName,
    publish,
    warnings,
  };
}
