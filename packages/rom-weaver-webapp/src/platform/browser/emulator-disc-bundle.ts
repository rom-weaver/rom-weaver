import { throwIfAborted } from "../../lib/errors.ts";
import { createRomWeaverOutputScope } from "../../lib/runtime/run-output-paths.ts";
import { relaySimpleProgress } from "../../lib/runtime/wasm-command-shared.ts";
import type { invokeRomWeaverExtractAllWorker } from "../../lib/runtime/wasm-compression-commands.ts";
import { invokeRomWeaverPlaylistWrite } from "../../lib/runtime/wasm-playlist-commands.ts";
import { joinVfsPath } from "../../storage/vfs/path.ts";
import { readBundleZip, toBundleError } from "./emulator-bundle-output.ts";
import { writeTextToBrowserVfs } from "./workflow-runtime-vfs-cleanup.ts";

type DiscBundleSheet = {
  fileName: string;
  text: string;
  /** Each name in `text`, and where that track is stored. */
  trackPaths: Record<string, string>;
};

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
const prepareDiscEmulatorBundle = async (sheet: DiscBundleSheet, name: string, options: DiscBundleOptions = {}) => {
  const scope = createRomWeaverOutputScope();
  // On success the bundle stays in the scope until the game closes, so the player reads it from storage.
  let keepScope = false;
  try {
    throwIfAborted(options.signal);
    const sheetPath = joinVfsPath(scope.rootPath, sheet.fileName);
    await writeTextToBrowserVfs(sheetPath, sheet.text);
    const output = joinVfsPath(scope.rootPath, `${name}.zip`);
    const tracks = Object.entries(sheet.trackPaths);
    await invokeRomWeaverPlaylistWrite({
      codec: "store",
      inputs: [sheetPath],
      knownPaths: [sheetPath, ...tracks.map(([, path]) => path)],
      name,
      onEvent: relaySimpleProgress(options.onProgress),
      output,
      rename: true,
      signal: options.signal,
      // The engine looks for each track beside the sheet, so point those names at the extracted files.
      stagedPaths: Object.fromEntries(tracks.map(([track, path]) => [joinVfsPath(scope.rootPath, track), path])),
    });
    throwIfAborted(options.signal);
    const blob = await readBundleZip(output, "The disc archive is missing or empty.", options.signal);
    keepScope = true;
    const release = async () => {
      await scope.cleanup().catch(() => undefined);
    };
    return { blob, release };
  } catch (error) {
    throw await toBundleError(error, {
      operationLabel: "Preparing CD tracks",
      outOfMemory:
        "This disc needs more memory to prepare all of its tracks. Close other games or try a browser with more memory.",
      storageFull:
        "There is not enough browser storage to prepare every track of this disc. Free browser storage and try again.",
    });
  } finally {
    if (!keepScope) await scope.cleanup().catch(() => undefined);
  }
};

export { type DiscBundleSheet, prepareDiscEmulatorBundle };
