import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicOutput } from "../types/workflow-runtime-types.ts";

/** What a kept download needs. A finished archive or any other written output has it. */
export type KeptOutput = Pick<PublicOutput, "dispose" | "fileName" | "prepareDownload" | "size"> & {
  saveAs: (options?: { fileName?: string; interactive?: boolean }) => Promise<unknown>;
};

type WriteZipInput<Output extends KeptOutput> = {
  /** The name to save under. It defaults to the ZIP's own. */
  fileName?: string;
  /** Runs once the finished ZIP is kept. */
  onKept?: () => void;
  /** Writes the ZIP. It MUST stop when the signal aborts. */
  write: (signal: AbortSignal) => Promise<Output>;
};

/**
 * Holds the last ZIP a form wrote. `saveAs` returns once the browser starts reading the file.
 * The ZIP MUST stay in storage until it is replaced. Disposing it early cancels a large download
 * mid-transfer. Unmounting aborts the write in `zipAbortRef` and frees the kept ZIP.
 */
export function useKeptZip<Output extends KeptOutput = PublicOutput>() {
  const zipAbortRef = useRef<AbortController | null>(null);
  const keptZipRef = useRef<Output | null>(null);
  const [keptZip, setKeptZip] = useState<Output | null>(null);

  const disposeZip = useCallback(() => {
    const old = keptZipRef.current;
    keptZipRef.current = null;
    setKeptZip(null);
    void old?.dispose();
  }, []);

  /** Keeps a finished ZIP. Frees it instead when a cancel or an unmount aborted the write first. Returns whether it was kept. */
  const keepZip = useCallback((output: Output, signal: AbortSignal) => {
    if (signal.aborted) {
      void output.dispose();
      return false;
    }
    keptZipRef.current = output;
    setKeptZip(output);
    return true;
  }, []);

  // Saves without a tap: the write's tap is too old for an iOS share sheet (#1893). Returns whether the ZIP was written.
  const writeZip = useCallback(
    async ({ fileName, onKept, write }: WriteZipInput<Output>) => {
      const abort = new AbortController();
      zipAbortRef.current = abort;
      // Free the last ZIP first. A second one then needs no more free space than the first.
      disposeZip();
      try {
        const output = await write(abort.signal);
        if (!keepZip(output, abort.signal)) return false;
        onKept?.();
        // Prepare the download now so the later tap can open the share sheet in time.
        void output.prepareDownload?.().catch(() => undefined);
        // Not interactive: this tap is too old for a share sheet. The download tap opens one.
        if (typeof window !== "undefined") await output.saveAs({ fileName: fileName ?? output.fileName });
        return true;
      } catch (cause) {
        if (!abort.signal.aborted) throw cause;
        return false;
      } finally {
        zipAbortRef.current = null;
      }
    },
    [disposeZip, keepZip],
  );

  // The download tap. It MUST be the tap's first await.
  const saveKeptZip = (output: KeptOutput, fileName?: string) =>
    output.saveAs({ fileName: fileName ?? output.fileName, interactive: true });

  useEffect(
    () => () => {
      zipAbortRef.current?.abort();
      disposeZip();
    },
    [disposeZip],
  );

  return { disposeZip, keptZip, saveKeptZip, writeZip, zipAbortRef };
}
