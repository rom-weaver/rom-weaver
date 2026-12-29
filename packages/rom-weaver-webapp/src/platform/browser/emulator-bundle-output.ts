import { getEngineError, OUT_OF_MEMORY_MESSAGE_REGEX, RomWeaverError, throwIfAborted } from "../../lib/errors.ts";
import { withBrowserOutputStorageFailureContext } from "../../storage/browser/browser-output-storage-guard.ts";
import type { joinVfsPath } from "../../storage/vfs/path.ts";
import { readRuntimeOutputFile } from "../../storage/vfs/runtime-output.ts";
import { browserVfs } from "./workflow-runtime-vfs-cleanup.ts";

/** Reads the ZIP a player bundle was written to, and throws `missingMessage` when it is missing or empty. */
const readBundleZip = async (path: ReturnType<typeof joinVfsPath>, missingMessage: string, signal?: AbortSignal) => {
  const size = (await browserVfs.stat(path))?.size ?? 0;
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error(missingMessage);
  const blob = await readRuntimeOutputFile({ path, size, vfs: browserVfs, mediaType: "application/zip" }, signal);
  throwIfAborted(signal);
  return blob;
};

// A coded engine failure is out-of-memory only by its code; the type and text are the signal for errors without one.
const isOutOfMemory = (error: unknown): boolean => {
  const engine = getEngineError(error);
  if (engine) return engine.code === "resource.out_of_memory";
  return error instanceof RangeError || (error instanceof Error && OUT_OF_MEMORY_MESSAGE_REGEX.test(error.message));
};

type BundleFailureMessages = { operationLabel: string; storageFull: string; outOfMemory: string };

/** Name the storage or memory shortage behind a failed bundle. Any other error comes back unchanged. */
const toBundleError = async (error: unknown, messages: BundleFailureMessages): Promise<unknown> => {
  const { operationLabel, storageFull, outOfMemory } = messages;
  const storageError = await withBrowserOutputStorageFailureContext(error, { operationLabel });
  if (storageError !== error || (error instanceof DOMException && error.name === "QuotaExceededError")) {
    return new RomWeaverError("STORAGE_FULL", storageFull, { cause: error });
  }
  if (isOutOfMemory(error)) return new RomWeaverError("OUT_OF_MEMORY", outOfMemory, { cause: error });
  return error;
};

export { readBundleZip, toBundleError };
