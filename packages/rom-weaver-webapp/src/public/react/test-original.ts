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

const pickedEntryNames = new WeakMap<Blob, string>();

/** The entry the visitor picked from an archive that was sent to the Test tab. */
export const getPickedEntryName = (source: Blob): string | undefined => pickedEntryNames.get(source);

/** Open a staged source in the Test tab exactly as loaded. `entryName` names the entry to play from an archive. */
export const testOriginal = async (source: File | FileSystemFileHandle, entryName?: string): Promise<void> => {
  const file = source instanceof File ? source : await source.getFile();
  if (entryName) pickedEntryNames.set(file, entryName);
  else pickedEntryNames.delete(file);
  handler?.([file]);
};
