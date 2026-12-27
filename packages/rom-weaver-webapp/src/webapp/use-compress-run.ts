import { useCallback, useEffect, useRef, useState } from "react";
import { createLogger } from "../lib/logging.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import { toApplyWorkflowSettings } from "../public/react/settings-context.tsx";
import type { PublicOutput } from "../types/workflow-runtime-types.ts";
import {
  compressErrorMessage,
  compressFiles,
  type getCompressFormats,
  type ValidatedCompressInput,
} from "./compress-service.ts";

type CompressProgress = { label: string; percent: number | null };
type CompressRunRequest = {
  files: File[];
  format: ReturnType<typeof getCompressFormats>[number];
  outputName: string;
  settings: Parameters<typeof toApplyWorkflowSettings>[0];
  /** The staging probe of `files`; the run reuses it instead of probing again. */
  validated?: ValidatedCompressInput;
};

const logger = createLogger("compress-run");

const disposeOutput = (output: PublicOutput | null) => {
  void output?.dispose().catch((cause: unknown) => logger.warn("Output cleanup failed", { cause }));
};

const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** New runs, clearOutput and unmount release the previous output. Late results are discarded. */
const useCompressRun = (localizer: Localizer) => {
  const [output, setOutput] = useState<PublicOutput | null>(null);
  const [saveStarted, setSaveStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [progress, setProgress] = useState<CompressProgress | null>(null);
  const [error, setError] = useState("");
  const outputRef = useRef<PublicOutput | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);

  const clearOutput = useCallback(() => {
    disposeOutput(outputRef.current);
    outputRef.current = null;
    setOutput(null);
    setSaveStarted(false);
  }, []);

  useEffect(
    () => () => {
      runIdRef.current += 1;
      abortRef.current?.abort();
      disposeOutput(outputRef.current);
    },
    [],
  );

  const cancel = useCallback(() => abortRef.current?.abort(), []);
  /** The run was cancelled and is still winding down. */
  const isStopping = useCallback(() => !!abortRef.current?.signal.aborted, []);

  const saveAutomatically = async (result: PublicOutput, runId: number) => {
    // The forms MUST NOT release the output while it is being saved, by the run or by a download tap.
    setDownloadBusy(true);
    try {
      // Not interactive: the run's tap is too old for a share sheet. The download tap opens one.
      await result.saveAs({ fileName: result.fileName });
      if (outputRef.current === result) setSaveStarted(true);
    } catch (cause) {
      logger.warn("Automatic download failed; the download button stays", { cause });
    } finally {
      if (runId === runIdRef.current) setDownloadBusy(false);
    }
  };

  const run = async ({ files, format, outputName, settings, validated }: CompressRunRequest) => {
    const runId = ++runIdRef.current;
    const abort = new AbortController();
    abortRef.current = abort;
    clearOutput();
    setBusy(true);
    setProgress(null);
    setError("");
    try {
      const { browserRuntime } = await import("../platform/browser/workflow-runtime.ts");
      const options = toApplyWorkflowSettings(settings);
      const result = await compressFiles(
        files,
        {
          ...options,
          output: { ...options.output, compression: format, outputName },
          signal: abort.signal,
          onLog: options.logging?.sink,
          onProgress: (event) => {
            if (runId !== runIdRef.current || abort.signal.aborted) return;
            setProgress((previous) => ({
              label: event.label || previous?.label || "",
              percent: typeof event.percent === "number" ? event.percent : (previous?.percent ?? null),
            }));
          },
        },
        browserRuntime,
        validated,
      );
      if (abort.signal.aborted || runId !== runIdRef.current) {
        await result.dispose();
        return;
      }
      outputRef.current = result;
      setOutput(result);
      // Prepare the download now so a later tap can open an iOS share sheet in time.
      void result.prepareDownload?.().catch(() => undefined);
      await saveAutomatically(result, runId);
    } catch (cause) {
      if (!abort.signal.aborted && runId === runIdRef.current) setError(compressErrorMessage(localizer, cause));
    } finally {
      if (runId === runIdRef.current) {
        abortRef.current = null;
        setBusy(false);
        setProgress(null);
      }
    }
  };

  const download = async () => {
    if (!output || busy || downloadBusy) return;
    const runId = runIdRef.current;
    setDownloadBusy(true);
    setError("");
    try {
      // The output MUST stay alive after saveAs returns while the browser reads the download.
      await output.saveAs({ fileName: output.fileName, interactive: true });
      if (outputRef.current === output) setSaveStarted(true);
    } catch (cause) {
      if (runId === runIdRef.current) setError(errorText(cause));
    } finally {
      if (runId === runIdRef.current) setDownloadBusy(false);
    }
  };

  return {
    busy,
    cancel,
    clearOutput,
    download,
    downloadBusy,
    error,
    isStopping,
    output,
    progress,
    run,
    saveStarted,
    setError,
  };
};

export { useCompressRun };
