import { DISC_ID_ALGORITHM } from "../../lib/disc-id.ts";
import { getEngineError, OUT_OF_MEMORY_MESSAGE_REGEX, RomWeaverError, throwIfAborted } from "../../lib/errors.ts";
import { createRomWeaverOutputScope } from "../../lib/runtime/run-output-paths.ts";
import { toRomWeaverOptions } from "../../lib/runtime/run-options.ts";
import { ensureRomWeaverSuccess } from "../../lib/runtime/run-result-parsing.ts";
import { invokeRomWeaverChecksumWorker } from "../../lib/runtime/wasm-checksum-command.ts";
import { invokeRomWeaverExtractAllWorker } from "../../lib/runtime/wasm-compression-commands.ts";
import { relaySimpleProgress, runRomWeaverJson } from "../../lib/runtime/wasm-command-shared.ts";
import { withBrowserOutputStorageFailureContext } from "../../storage/browser/browser-output-storage-guard.ts";
import { joinVfsPath } from "../../storage/vfs/path.ts";
import { readRuntimeOutputFile } from "../../storage/vfs/runtime-output.ts";
import type { RuntimeWorkerIo } from "../../types/workflow-runtime-adapter.ts";
import { createRomWeaverCommand } from "../../wasm/index.ts";
import { browserVfs } from "./workflow-runtime-vfs-cleanup.ts";

type PbpBundleOptions = {
  onProgress?: Parameters<typeof invokeRomWeaverExtractAllWorker>[1];
  signal?: AbortSignal;
};

// A coded engine failure is out-of-memory only by its code; the type and text are the signal for errors without one.
const isOutOfMemory = (error: unknown): boolean => {
  const engine = getEngineError(error);
  if (engine) return engine.code === "resource.out_of_memory";
  return error instanceof RangeError || (error instanceof Error && OUT_OF_MEMORY_MESSAGE_REGEX.test(error.message));
};

type ExtractedPbpFiles = Awaited<ReturnType<typeof invokeRomWeaverExtractAllWorker>>;

const splitExtractedDiscs = (extracted: ExtractedPbpFiles, discCount: number) => {
  const cues = extracted.filter((entry) => /\.cue$/i.test(entry.fileName || ""));
  const bins = extracted.filter((entry) => /\.bin$/i.test(entry.fileName || ""));
  if (
    cues.length !== discCount ||
    bins.length !== discCount ||
    extracted.length !== discCount * 2 ||
    new Set(extracted.map((entry) => entry.filePath)).size !== extracted.length
  ) {
    throw new Error(`PBP extraction did not return every disc and cue sheet (${discCount} discs expected).`);
  }
  return { bins, cues };
};

const sumExtractedSizes = async (extracted: ExtractedPbpFiles): Promise<number> => {
  const sizes = await Promise.all(
    extracted.map(async (entry) => {
      const size = entry.size ?? (await browserVfs.stat(entry.filePath))?.size;
      if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0)
        throw new Error("PBP extraction did not report every disc's complete size.");
      return size;
    }),
  );
  return sizes.reduce((total, size) => total + size, 0);
};

/** Name the storage or memory shortage behind a failed bundle. Any other error comes back unchanged. */
const toPbpBundleError = async (error: unknown): Promise<unknown> => {
  const storageError = await withBrowserOutputStorageFailureContext(error, { operationLabel: "Preparing PBP discs" });
  if (storageError !== error || (error instanceof DOMException && error.name === "QuotaExceededError")) {
    return new RomWeaverError(
      "STORAGE_FULL",
      "There is not enough browser storage to prepare every PBP disc. Free browser storage and try again.",
      { cause: error },
    );
  }
  if (isOutOfMemory(error)) {
    return new RomWeaverError(
      "OUT_OF_MEMORY",
      "This PBP needs more memory to prepare all of its discs. Close other games or try a browser with more memory.",
      { cause: error },
    );
  }
  return error;
};

const preparePbpEmulatorBundle = async (
  workerIo: RuntimeWorkerIo,
  source: Blob,
  _fileName: string,
  discCount: number,
  options: PbpBundleOptions = {},
) => {
  const scope = createRomWeaverOutputScope();
  // On success the bundle stays in the scope until the game closes, so the player reads it from storage.
  let keepScope = false;
  let staged: Awaited<ReturnType<RuntimeWorkerIo["stageSource"]>> | undefined;
  try {
    throwIfAborted(options.signal);
    staged = await workerIo.stageSource({
      fallbackFileName: "game.pbp",
      pathPrefix: "emulator-pbp",
      scope: "archive",
      source: new File([source], "game.pbp", { type: source.type }),
    });
    throwIfAborted(options.signal);
    const extracted = await invokeRomWeaverExtractAllWorker(
      {
        inputPath: staged.filePath,
        outDirPath: joinVfsPath(scope.rootPath, "discs"),
        interactiveSelectionEnabled: false,
        knownInputPaths: [staged.filePath],
        noIgnore: true,
        signal: options.signal,
      },
      options.onProgress,
    );
    throwIfAborted(options.signal);
    const { bins, cues } = splitExtractedDiscs(extracted, discCount);
    const expandedSizeBytes = await sumExtractedSizes(extracted);
    const checksumSource = discCount === 1 ? bins[0]?.filePath : staged.filePath;
    if (!checksumSource) throw new Error("PBP extraction returned no disc to checksum.");
    const { checksums } = await invokeRomWeaverChecksumWorker({
      // A PBP of one disc shares its save with the disc's BIN and CHD.
      algorithms: discCount === 1 ? ["sha1", DISC_ID_ALGORITHM] : ["sha1"],
      autoExtract: false,
      onProgress: options.onProgress,
      signal: options.signal,
      sourcePath: checksumSource,
    });
    throwIfAborted(options.signal);
    // The archive stem becomes the playlist stem, which names the core's save file; a shared stem would share one memory card.
    const bundleStem = (checksums.sha1 ?? "").toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(bundleStem)) throw new Error("PBP extraction returned no SHA-1 checksum.");
    const archivePath = joinVfsPath(scope.rootPath, `${bundleStem}.zip`);
    const result = await runRomWeaverJson(
      createRomWeaverCommand("playlist", {
        input: cues.map((entry) => entry.filePath),
        output: archivePath,
        layout: "flat",
        mode: "copy",
        staged_paths: Object.fromEntries(extracted.map((entry) => [entry.filePath, entry.filePath])),
      }),
      toRomWeaverOptions({
        interactiveSelectionEnabled: false,
        invalidateMountCacheBeforeRun: true,
        knownInputPaths: extracted.map((entry) => entry.filePath),
        onEvent: relaySimpleProgress(options.onProgress),
        signal: options.signal,
      }),
    );
    ensureRomWeaverSuccess(result, "Could not prepare the PBP disc playlist.");
    throwIfAborted(options.signal);
    const stat = await browserVfs.stat(archivePath);
    const archiveSize = stat?.size ?? 0;
    if (!Number.isSafeInteger(archiveSize) || archiveSize <= 0)
      throw new Error("The PBP disc playlist archive is missing or empty.");
    const blob = await readRuntimeOutputFile(
      { path: archivePath, size: archiveSize, vfs: browserVfs, mediaType: "application/zip" },
      options.signal,
    );
    throwIfAborted(options.signal);
    // The playlist archive holds every disc, so the extracted copies can go now; release removes the rest.
    await Promise.all(extracted.map((entry) => browserVfs.remove(entry.filePath).catch(() => undefined)));
    keepScope = true;
    const release = async () => {
      await scope.cleanup().catch(() => undefined);
    };
    return { blob, checksum: checksums.sha1, discId: checksums[DISC_ID_ALGORITHM], expandedSizeBytes, release };
  } catch (error) {
    throw await toPbpBundleError(error);
  } finally {
    if (!keepScope) await scope.cleanup().catch(() => undefined);
    await staged?.cleanup().catch(() => undefined);
  }
};

export { preparePbpEmulatorBundle };
