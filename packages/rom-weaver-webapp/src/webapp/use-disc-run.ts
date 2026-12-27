import { useCallback, useRef, useState } from "react";
import type { useCompressRun } from "./use-compress-run.ts";

type CompressRun = ReturnType<typeof useCompressRun>;
/** `warnings` name the discs kept as stored. */
type DiscRunFiles = { dispose: () => Promise<void>; files: File[]; warnings: string[] };
type CompressRequest = Omit<Parameters<CompressRun["run"]>[0], "files" | "validated">;

/** A compression whose disc files are first written in the chosen BIN layout. */
const useDiscRun = (compressRun: CompressRun) => {
  const [preparing, setPreparing] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const run = async (request: CompressRequest, prepare: (signal: AbortSignal) => Promise<DiscRunFiles>) => {
    const abort = new AbortController();
    abortRef.current = abort;
    setPreparing(true);
    setWarnings([]);
    try {
      const prepared = await prepare(abort.signal);
      if (abort.signal.aborted) await prepared.dispose();
      else {
        setWarnings(prepared.warnings);
        await compressRun.run({ ...request, files: prepared.files }).finally(prepared.dispose);
      }
    } catch (cause) {
      if (!abort.signal.aborted) compressRun.setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (abortRef.current === abort) abortRef.current = null;
      setPreparing(false);
    }
  };

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    setWarnings([]);
  }, []);

  /** The run was cancelled and is still winding down. */
  const isStopping = useCallback(() => !!abortRef.current?.signal.aborted, []);

  // They describe the output, so they go when it does.

  return { cancel, isStopping, preparing, run, warnings: compressRun.output ? warnings : [] };
};

export { useDiscRun };
