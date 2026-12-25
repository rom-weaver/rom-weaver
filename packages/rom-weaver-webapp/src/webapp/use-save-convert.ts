import { useCallback, useEffect, useRef, useState } from "react";
import type { BrowserSaveConvertInput } from "../platform/browser/browser-save-convert-api.ts";
import { triggerBrowserDownload } from "../platform/browser/browser-download.ts";
import { toApplyWorkflowSettings, useRomWeaverSettings } from "../public/react/settings-context.tsx";
import { readRuntimeOutputBlob } from "../storage/vfs/runtime-output.ts";

type SaveConvertResult = { file: File; warnings: string[] };
type SaveConvertRun = Omit<BrowserSaveConvertInput, "signal"> & {
  /** The download's name. Several converted files go into a ZIP of this name. */
  fileName: string;
};

/** Converts saves and keeps the finished download until the next run or `clear`. */
export function useSaveConvert() {
  const settings = useRomWeaverSettings();
  const abortRef = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<SaveConvertResult | null>(null);

  const packFiles = async (files: File[], baseName: string): Promise<Blob> => {
    const [{ compressFiles }, { browserRuntime }] = await Promise.all([
      import("./compress-service.ts"),
      import("../platform/browser/workflow-runtime.ts"),
    ]);
    const options = toApplyWorkflowSettings(settings);
    const output = await compressFiles(
      files,
      { ...options, output: { ...options.output, compression: "zip", outputName: baseName } },
      browserRuntime,
    );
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

  const run = async ({ fileName, ...input }: SaveConvertRun) => {
    clear();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    try {
      const { convertSaves } = await import("../platform/browser/browser-save-convert-api.ts");
      const { files, warnings } = await convertSaves({ ...input, signal: controller.signal });
      const [single] = files;
      const packed = single && input.format !== "n64-files" ? single : await packFiles(files, input.baseName);
      if (controller.signal.aborted) return;
      const file = new File([packed], fileName, { type: "application/octet-stream" });
      setResult({ file, warnings });
      // Not interactive: this tap is too old for an iOS share sheet. The download tap opens one (#1893).
      await triggerBrowserDownload(file, fileName);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (abortRef.current === controller) setBusy(false);
    }
  };

  const download = async () => {
    if (!result) return;
    try {
      await triggerBrowserDownload(result.file, result.file.name, { interactive: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return { busy, clear, download, error, result, run };
}
