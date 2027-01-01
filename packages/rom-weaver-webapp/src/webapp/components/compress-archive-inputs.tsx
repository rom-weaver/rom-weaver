import { useCallback, useEffect, useRef, useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import { getErrorCode } from "../../presentation/errors.ts";
import { useCandidateSelection } from "../../public/react/candidate-selection.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import {
  disposeOpenedOutputs,
  extractCompressEntries,
  type ListedCompressEntry,
  listCompressInput,
  type OpenedCompressEntry,
} from "../compress-service.ts";

type PendingArchive = {
  id: number;
  name: string;
  percent: number | null;
  phase: "extracting" | "reading";
  /** The staged file this archive already has. It stays until the picker adds something. */
  replaces?: number;
  size: number;
};
/** `packed` marks an archive to add as it is. */
type StagedArchiveEntry = { file: File; id: number; packed?: boolean; sourceName: string };
type CompressArchiveInputsOptions = {
  nextId: () => number;
  onAdd: (entries: StagedArchiveEntry[], replaces?: number) => void;
  onError: (message: string) => void;
};

const logger = createLogger("compress-archive-inputs");

// Splits extracted entries into the ones the picker chose and the rest.
const partitionEntries = (entries: OpenedCompressEntry[], chosen: string[]) => {
  const chosenPaths = new Set(chosen);
  return {
    picked: entries.filter((entry) => chosenPaths.has(entry.path)),
    unpicked: entries.filter((entry) => !chosenPaths.has(entry.path)),
  };
};

type ArchiveOpenJob = {
  chooseEntries: (sourceName: string, listed: ListedCompressEntry[]) => Promise<string[] | "keep">;
  file: File;
  isStopped: () => boolean;
  onExtracting: () => void;
  onHeld: (outputs: PublicOutput[]) => void;
  onKept: () => void;
  onPicked: (picked: OpenedCompressEntry[], listedCount: number) => void;
  progress: NonNullable<Parameters<typeof listCompressInput>[2]>;
  /** Extracted entries that nobody staged yet. The caller disposes whatever is left here. */
  unstaged: OpenedCompressEntry[];
};

/**
 * The chosen entries, taken from a listing that already extracted them or extracted now. The rest stay in
 * `job.unstaged`. Returns nothing when the job was stopped during extraction.
 */
const takeChosenEntries = async (
  job: ArchiveOpenJob,
  {
    browserRuntime,
    chosen,
    listing,
  }: {
    browserRuntime: Parameters<typeof extractCompressEntries>[2];
    chosen: string[];
    listing: Awaited<ReturnType<typeof listCompressInput>>;
  },
): Promise<OpenedCompressEntry[] | undefined> => {
  if (listing.extracted) {
    const { picked, unpicked } = partitionEntries(job.unstaged, chosen);
    job.unstaged = unpicked;
    return picked;
  }
  job.onExtracting();
  job.unstaged = await extractCompressEntries(job.file, chosen, browserRuntime, job.progress);
  if (job.isStopped()) return undefined;
  const picked = job.unstaged;
  job.unstaged = [];
  return picked;
};

/** A staged archive that fails to open is already there. A new one is added as it is. */
const addMissing = (replaces: number | undefined, add: () => void) => {
  if (replaces === undefined) add();
};

/** Lists one archive and asks which entries to add. Hands over the picked ones, extracting if needed. */
const openArchiveJob = async (job: ArchiveOpenJob) => {
  const { file, progress } = job;
  const { browserRuntime } = await import("../../platform/browser/workflow-runtime.ts");
  const listing = await listCompressInput(file, browserRuntime, progress);
  // A listing that fell back to full extraction already holds its files.
  // The caller disposes whatever is not staged.
  job.unstaged = listing.extracted ?? [];
  if (job.unstaged.length) job.onHeld(job.unstaged.map((entry) => entry.output));
  if (job.isStopped()) return;
  if (!listing.entries.length) throw new Error(`No files were found in ${file.name}`);
  const chosen = await job.chooseEntries(file.name, listing.entries);
  if (job.isStopped()) return;
  if (chosen === "keep") {
    job.onKept();
    return;
  }
  const picked = await takeChosenEntries(job, { browserRuntime, chosen, listing });
  if (!picked) return;
  job.onPicked(picked, listing.entries.length);
};

/**
 * Opens archives for Compress and Convert, and compressed disc images for Compress, the way Apply opens its inputs:
 * list the entries, ask which ones to add, then extract only those. Nothing is extracted before the
 * answer, so Keep packed and unpicked entries cost no storage. The picker always opens, even for one
 * entry, because its Keep packed switch adds the archive unchanged. An archive that cannot be listed
 * or extracted is added unchanged with an error.
 * The hook owns each staged entry's stored copy until `release` or unmount disposes it.
 */
const useCompressArchiveInputs = ({ nextId, onAdd, onError }: CompressArchiveInputsOptions) => {
  const localizer = useUiLocalizer();
  const { candidateSelectionDialog, selectFile } = useCandidateSelection();
  const [pending, setPending] = useState<PendingArchive[]>([]);
  const abortsRef = useRef(new Map<number, AbortController>());
  const ownedRef = useRef(new Map<number, PublicOutput>());
  // Fallback-extracted files waiting on a picker that may never answer if the form unmounts.
  const heldRef = useRef(new Map<number, PublicOutput[]>());
  const mountedRef = useRef(true);

  const chooseEntries = useCallback(
    async (sourceName: string, listed: ListedCompressEntry[]): Promise<string[] | "keep"> => {
      const choice = await selectFile({
        candidates: listed.map((entry, index) => ({
          defaultSelected: true,
          fileName: entry.path.split("/").filter(Boolean).join(" › "),
          id: String(index),
          kind: "rom",
          selectable: true,
          ...(typeof entry.size === "number" ? { size: entry.size } : {}),
          type: "file",
        })),
        keepSourceLabel: localizer.message("ui.compress.keepPacked"),
        multiSelect: true,
        role: "input",
        sourceName,
        warnings: [],
      });
      if (choice.keepSource) return "keep";
      const ids = new Set(choice.ids ?? [choice.id]);
      return listed.filter((_entry, index) => ids.has(String(index))).map((entry) => entry.path);
    },
    [localizer, selectFile],
  );

  const release = useCallback((stagedId: number) => {
    const output = ownedRef.current.get(stagedId);
    if (!output) return;
    ownedRef.current.delete(stagedId);
    void disposeOpenedOutputs([output]);
  }, []);

  const open = useCallback(
    async (file: File, replaces?: number) => {
      const pendingId = nextId();
      const abort = new AbortController();
      abortsRef.current.set(pendingId, abort);
      const updatePending = (changes: Partial<PendingArchive>) =>
        setPending((previous) => previous.map((entry) => (entry.id === pendingId ? { ...entry, ...changes } : entry)));
      setPending((previous) => [
        ...previous,
        { id: pendingId, name: file.name, percent: null, phase: "reading", replaces, size: file.size },
      ]);
      const progress = {
        onProgress: (event: { percent?: number | null }) => {
          if (!abort.signal.aborted && typeof event.percent === "number") updatePending({ percent: event.percent });
        },
        signal: abort.signal,
      };
      const isStopped = () => abort.signal.aborted || !mountedRef.current;
      const addUnchanged = () => {
        const id = nextId();
        // The same file stays staged under a new id, so its stored copy moves to that id.
        const stored = replaces === undefined ? undefined : ownedRef.current.get(replaces);
        if (replaces !== undefined && stored) {
          ownedRef.current.delete(replaces);
          ownedRef.current.set(id, stored);
        }
        onAdd([{ file, id, packed: true, sourceName: file.name }], replaces);
      };
      const job: ArchiveOpenJob = {
        chooseEntries,
        file,
        isStopped,
        onExtracting: () => updatePending({ percent: null, phase: "extracting" }),
        onHeld: (outputs) => heldRef.current.set(pendingId, outputs),
        onKept: () => {
          logger.trace("open.kept", { fileName: file.name });
          addUnchanged();
        },
        onPicked: (picked, listed) => {
          const staged = picked.map((entry) => {
            const id = nextId();
            ownedRef.current.set(id, entry.output);
            return { file: entry.file, id, sourceName: file.name };
          });
          logger.trace("open.staged", { chosen: staged.length, fileName: file.name, listed });
          onAdd(staged, replaces);
          if (replaces !== undefined) release(replaces);
        },
        progress,
        unstaged: [],
      };
      try {
        await openArchiveJob(job);
      } catch (cause) {
        if (isStopped()) return;
        if (getErrorCode(cause) === "WORKFLOW_SELECTION_SKIPPED") return;
        // A file that cannot be opened still packs as-is, so it is added unchanged rather than dropped.
        const reason = cause instanceof Error ? cause.message : String(cause);
        logger.debug("open.failed; adding unchanged", { fileName: file.name, reason });
        addMissing(replaces, addUnchanged);
        onError(`${file.name} could not be opened, so it was added unchanged. ${reason}`);
      } finally {
        abortsRef.current.delete(pendingId);
        heldRef.current.delete(pendingId);
        void disposeOpenedOutputs(job.unstaged.map((entry) => entry.output));
        if (mountedRef.current) setPending((previous) => previous.filter((entry) => entry.id !== pendingId));
      }
    },
    [chooseEntries, nextId, onAdd, onError, release],
  );

  const cancel = useCallback((pendingId: number) => abortsRef.current.get(pendingId)?.abort(), []);

  useEffect(() => {
    mountedRef.current = true;
    const aborts = abortsRef.current;
    const held = heldRef.current;
    const owned = ownedRef.current;
    return () => {
      mountedRef.current = false;
      for (const abort of aborts.values()) abort.abort();
      void disposeOpenedOutputs([...[...held.values()].flat(), ...owned.values()]);
      held.clear();
      owned.clear();
    };
  }, []);

  return { cancel, dialog: candidateSelectionDialog, open, pending, release };
};

export { type PendingArchive, useCompressArchiveInputs };
