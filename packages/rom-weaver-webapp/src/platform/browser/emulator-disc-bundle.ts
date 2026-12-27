import { RomWeaverError, throwIfAborted } from "../../lib/errors.ts";
import { createRomWeaverOutputScope } from "../../lib/runtime/run-output-paths.ts";
import { relaySimpleProgress } from "../../lib/runtime/wasm-command-shared.ts";
import type { invokeRomWeaverExtractAllWorker } from "../../lib/runtime/wasm-compression-commands.ts";
import { invokeRomWeaverPlaylistWrite } from "../../lib/runtime/wasm-playlist-commands.ts";
import { withBrowserOutputStorageFailureContext } from "../../storage/browser/browser-output-storage-guard.ts";
import { joinVfsPath } from "../../storage/vfs/path.ts";
import { readRuntimeOutputFile } from "../../storage/vfs/runtime-output.ts";
import { browserVfs } from "./workflow-runtime-vfs-cleanup.ts";

type DiscBundleOptions = {
  onProgress?: Parameters<typeof invokeRomWeaverExtractAllWorker>[1];
  signal?: AbortSignal;
};

/**
 * Bundles an extracted disc, its cue sheet and every track, into one `.zip` the player opens by the sheet. A lone BIN
 * reaches the core without the sheet, so the core sees one data track and plays no CD audio. The files in the ZIP
 * are renamed after `name`, which names the core's save file, and are stored so that neither side spends time
 * compressing them.
 */
const prepareDiscEmulatorBundle = async (
  cuePath: string,
  trackPaths: readonly string[],
  name: string,
  options: DiscBundleOptions = {},
) => {
  const scope = createRomWeaverOutputScope();
  // On success the bundle stays in the scope until the game closes, so the player reads it from storage.
  let keepScope = false;
  try {
    throwIfAborted(options.signal);
    const output = joinVfsPath(scope.rootPath, `${name}.zip`);
    await invokeRomWeaverPlaylistWrite({
      codec: "store",
      inputs: [cuePath],
      knownPaths: [cuePath, ...trackPaths],
      name,
      onEvent: relaySimpleProgress(options.onProgress),
      output,
      rename: true,
      signal: options.signal,
    });
    throwIfAborted(options.signal);
    const size = (await browserVfs.stat(output))?.size ?? 0;
    if (!Number.isSafeInteger(size) || size <= 0) throw new Error("The disc archive is missing or empty.");
    const blob = await readRuntimeOutputFile(
      { path: output, size, vfs: browserVfs, mediaType: "application/zip" },
      options.signal,
    );
    throwIfAborted(options.signal);
    keepScope = true;
    const release = async () => {
      await scope.cleanup().catch(() => undefined);
    };
    return { blob, release };
  } catch (error) {
    const storageError = await withBrowserOutputStorageFailureContext(error, { operationLabel: "Preparing CD tracks" });
    if (storageError !== error || (error instanceof DOMException && error.name === "QuotaExceededError")) {
      throw new RomWeaverError(
        "STORAGE_FULL",
        "There is not enough browser storage to prepare every track of this disc. Free browser storage and try again.",
        { cause: error },
      );
    }
    throw error;
  } finally {
    if (!keepScope) await scope.cleanup().catch(() => undefined);
  }
};

export { prepareDiscEmulatorBundle };
