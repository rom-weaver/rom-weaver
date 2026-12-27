import { useCallback, useEffect, useRef, useState } from "react";
import { useCandidateSelection } from "../../public/react/candidate-selection.tsx";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import {
  type ChosenInputs,
  chooseUndoInputs,
  type CollectedInputs,
  collectUndoInputs,
  disposeUnused,
  type PreparedUndoInput,
} from "./ppf-undo-staging.ts";

const runNow = (task: () => void) => task();

/** The picker was closed without a choice. */
const isSelectionSkipped = (cause: unknown) =>
  cause instanceof Error && "code" in cause && cause.code === "WORKFLOW_SELECTION_SKIPPED";

const getErrorMessage = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** `afterRun` delays deleting an input's extracted files until the restore that may read them settles. */
const usePpfUndoInputs = (
  onInputs: (rom?: File | null, patch?: File | null) => void,
  onError: (message: string) => void,
  afterRun: (task: () => void) => void = runNow,
) => {
  const { candidateSelectionDialog, selectFile } = useCandidateSelection();
  const [opening, setOpening] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const owned = useRef(new Map<File, PreparedUndoInput>());
  const abortRef = useRef<AbortController | null>(null);
  const release = useCallback(
    (file: File | null) => {
      const entry = file && owned.current.get(file);
      if (!entry) return;
      owned.current.delete(file);
      afterRun(() => {
        for (const output of [entry.output, ...(entry.companions || [])]) void output?.dispose();
      });
    },
    [afterRun],
  );
  useEffect(
    () => () => {
      abortRef.current?.abort();
      for (const file of owned.current.keys()) release(file);
    },
    [release],
  );

  /** Take ownership of the chosen inputs and report them with any notices. */
  const publish = useCallback(
    (chosen: ChosenInputs, { invalidPatch, notices }: CollectedInputs) => {
      for (const entry of Object.values(chosen)) owned.current.set(entry.file, entry);
      onInputs(chosen.rom?.file, chosen.patch?.file ?? (invalidPatch ? null : undefined));
      setWarnings(notices);
      if (!chosen.patch && invalidPatch) {
        onError("No valid PPF patch was selected. Add a valid PPF patch to continue.");
      }
    },
    [onError, onInputs],
  );
  const stage = useCallback(
    async (files: File[]) => {
      if (!files.length || abortRef.current) return;
      const abort = new AbortController();
      abortRef.current = abort;
      setOpening(true);
      setWarnings([]);
      const outputs: PublicOutput[] = [];
      try {
        const { browserRuntime } = await import("../../platform/browser/workflow-runtime.ts");
        const collected = await collectUndoInputs(files, browserRuntime, abort.signal, outputs);
        const chosen = await chooseUndoInputs(collected, files, selectFile);
        if (abort.signal.aborted) return;
        publish(chosen, collected);
      } catch (cause) {
        if (!(abort.signal.aborted || isSelectionSkipped(cause))) {
          onInputs(null, null);
          onError(getErrorMessage(cause));
        }
      } finally {
        await disposeUnused(outputs, owned.current.values());
        if (!abort.signal.aborted) setOpening(false);
        abortRef.current = null;
      }
    },
    [onError, onInputs, publish, selectFile],
  );
  const getPrepared = useCallback((file: File | null) => (file ? owned.current.get(file) : undefined), []);
  return { stage, opening, warnings, release, getPrepared, dialog: candidateSelectionDialog };
};

export { usePpfUndoInputs };
