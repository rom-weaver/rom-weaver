import { useCallback } from "react";
import { toApplyWorkflowSettings, useRomWeaverSettings } from "../public/react/settings-context.tsx";
import { readRuntimeOutputBlob } from "../storage/vfs/runtime-output.ts";
import type { PublicOutput } from "../types/workflow-runtime-types.ts";
import { useKeptZip } from "./use-kept-zip.ts";

export type SaveCompression = "none" | "zip" | "7z";

type SaveDownloadInput = {
  compression: SaveCompression;
  /** The saved file's name without its extension; it also names the archive. */
  outputName: string;
  /** The saved file's name inside an archive. */
  saveName: string;
};

/**
 * Prepares an edited save for download, packed into a ZIP or 7z when one is chosen.
 * `publish` writes the archive and saves once without a tap. `download` is the separate tap that
 * saves it again, because the tap that wrote the save is too old for an iOS web app's share sheet (#1893).
 */
export function useSaveDownload({ compression, outputName, saveName }: SaveDownloadInput) {
  const settings = useRomWeaverSettings();
  const { disposeZip: freeZip, keptZip, saveKeptZip, writeZip, zipAbortRef } = useKeptZip();

  /** Frees the kept archive and stops one still being packed. */
  const disposeZip = useCallback(() => {
    zipAbortRef.current?.abort();
    freeZip();
  }, [freeZip, zipAbortRef]);

  const packageSave = async (written: PublicOutput): Promise<PublicOutput> => {
    const [{ compressFiles }, { browserRuntime }] = await Promise.all([
      import("./compress-service.ts"),
      import("../platform/browser/workflow-runtime.ts"),
    ]);
    const saveFile = new File([await readRuntimeOutputBlob(written)], saveName, { type: "application/octet-stream" });
    const options = toApplyWorkflowSettings(settings);
    return compressFiles(
      [saveFile],
      { ...options, output: { ...options.output, compression, outputName } },
      browserRuntime,
    );
  };

  const publish = async (written: PublicOutput) => {
    if (compression === "none") {
      await written.saveAs();
      return;
    }
    await writeZip({ write: () => packageSave(written) });
  };

  /** What the Download tap saves: the written save, or its archive once packed. */
  const download = (written: PublicOutput) => saveKeptZip(compression === "none" ? written : (keptZip ?? written));

  return { disposeZip, download, isReady: compression === "none" || keptZip !== null, publish };
}
