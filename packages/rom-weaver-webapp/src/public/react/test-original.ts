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

/** Open a staged source in the Test tab exactly as loaded. */
export const testOriginal = async (source: File | FileSystemFileHandle): Promise<void> => {
  const file = source instanceof File ? source : await source.getFile();
  handler?.([file]);
};
