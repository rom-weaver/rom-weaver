import { useCallback, useEffect, useRef, useState } from "react";
import type { BrowserSaveConvertInput } from "../platform/browser/browser-save-convert-api.ts";
import { triggerBrowserDownload } from "../platform/browser/browser-download.ts";
import { useRomWeaverSettings } from "../public/react/settings-context.tsx";
import { readRuntimeOutputBlob } from "../storage/vfs/runtime-output.ts";
import { packSaveFiles } from "./pack-save-files.ts";
import { convertedExtension } from "./save-convert-options.ts";

type SaveConvertResult = { file: File; warnings: string[] };
type SaveConvertRun = Omit<BrowserSaveConvertInput, "signal"> & {
  /** The download's extension. Several converted files go into a ZIP instead. */
  extension: string;
};

const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** The only converted file, or undefined when the files MUST go into a ZIP. */
const singleConvertedFile = (files: File[], format: SaveConvertRun["format"]): File | undefined =>
  files.length > 1 || format === "n64-files" ? undefined : files[0];

/** Converts saves and keeps the finished download until the next run or `clear`. */
export function useSaveConvert() {
  const settings = useRomWeaverSettings();
  const abortRef = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<SaveConvertResult | null>(null);

  const packFiles = async (files: File[], baseName: string): Promise<Blob> => {
    const output = await packSaveFiles(files, { compression: "zip", outputName: baseName, settings });
    try {
      return await readRuntimeOutputBlob(output);
    } finally {
      await output.dispose();
    }
  };

  const clear = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setError("");
    setResult(null);
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  const run = async ({ extension, ...input }: SaveConvertRun) => {
    clear();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    try {
      const { convertSaves } = await import("../platform/browser/browser-save-convert-api.ts");
      const { files, warnings } = await convertSaves({ ...input, signal: controller.signal });
      const single = singleConvertedFile(files, input.format);
      const fileName = `${input.baseName}.${single ? convertedExtension(single, input.format, extension) : "zip"}`;
      const packed = single ?? (await packFiles(files, input.baseName));
      if (controller.signal.aborted) return;
      const file = new File([packed], fileName, { type: "application/octet-stream" });
      setResult({ file, warnings });
      // Not interactive: this tap is too old for an iOS share sheet. The download tap opens one (#1893).
      await triggerBrowserDownload(file, fileName);
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorText(cause));
    } finally {
      if (abortRef.current === controller) setBusy(false);
    }
  };

  const download = async () => {
    if (!result) return;
    try {
      await triggerBrowserDownload(result.file, result.file.name, { interactive: true });
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  return { busy, clear, download, error, result, run };
}
