import { getEmulatorJsCore } from "./components/emulatorjs.ts";

type TestOriginalHandler = (files: File[]) => void;

let handler: TestOriginalHandler | null = null;

/** The app shell registers how a file reaches the Test tab (the same hand-off as dropping it there). */
export const setTestOriginalHandler = (next: TestOriginalHandler): (() => void) => {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
};

/** A Test button is offered only when the shell can route the file and a core can play it. */
export const canTestOriginal = (platform: string | undefined, fileName: string | undefined): boolean =>
  handler !== null && !!getEmulatorJsCore(platform?.trim() || undefined, fileName);

/** Which ROM of an archive the visitor picked. */
export type PickedEntry = {
  /** The path inside the dropped archive, when the staged ROM came from one entry. */
  entryPath?: string;
  sha1?: string;
};

/** Reads the pick from a staged ROM's extraction chain: only a direct ROM leaf proves its archive path. */
export const toPickedEntry = (
  chain: ReadonlyArray<{ fileName: string; kind?: string }> | undefined,
  sha1: string | undefined,
): PickedEntry => {
  // A lone CHD or RVZ also has a chain, but its second level names a track, not an archive entry.
  const isArchive = /^(?:zip|7z|rar|tar)/i.test(chain?.[0]?.kind ?? "");
  // Extraction steps include sibling containers. With any such step, match by checksum instead.
  const entryPath = isArchive && chain?.[1]?.kind === "rom" ? chain[1].fileName : undefined;
  return { ...(entryPath ? { entryPath } : {}), ...(sha1 ? { sha1 } : {}) };
};

const pickedEntries = new WeakMap<Blob, PickedEntry>();

/** The pick of a source that was sent to the Test tab. */
export const getPickedEntry = (source: Blob): PickedEntry | undefined => pickedEntries.get(source);

/** Open a staged source in the Test tab exactly as loaded. `picked` names the ROM to play from an archive. */
export const testOriginal = async (source: File | FileSystemFileHandle, picked?: PickedEntry): Promise<void> => {
  const file = source instanceof File ? source : await source.getFile();
  if (picked?.entryPath || picked?.sha1) pickedEntries.set(file, picked);
  else pickedEntries.delete(file);
  handler?.([file]);
};
