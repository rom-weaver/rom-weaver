import { identifyGroupIdsForHints, loadIdentifyPackSelection, selectIdentifySlugs } from "./identify-packs.ts";
import {
  bumpOfflineWarmupPriority,
  pauseOfflineWarmup,
  resumeOfflineWarmup,
} from "../../webapp/pwa/offline-warmup-client.ts";
import { createBundleRuntime } from "../../lib/runtime/bundle-runtime.ts";
import { invokeRomWeaverChecksumWorker } from "../../lib/runtime/wasm-checksum-command.ts";
import { getPathBaseName } from "../../lib/path-utils.ts";
import { boundIdentifyWait, waitForIdentifyDownload } from "./bounded-identify-wait.ts";
import { isChecksummableInputAsset } from "../../lib/input/input-assets.ts";
import { createLogger, emitTraceLog } from "../../lib/logging.ts";
import { createRomWeaverOutputScope } from "../../lib/runtime/run-output-paths.ts";
import { romTypeFromEmittedFile } from "../../lib/runtime/run-result-parsing.ts";
import { assertBrowserBinarySource } from "../../lib/runtime/source-normalization.ts";
import {
  invokeRomWeaverWeaveCreateWorker,
  invokeRomWeaverWeaveParseWorker,
  invokeRomWeaverCheatWorker,
  invokeRomWeaverCreatePatchCandidatesWorker,
  invokeRomWeaverCreatePatchWorker,
  invokeRomWeaverIngestWorker,
  invokeRomWeaverPatchApplyWorker,
  invokeRomWeaverPatchValidateWorker,
  invokeRomWeaverTrimWorker,
  runRomWeaverProbeWorker,
} from "../../lib/runtime/wasm-command-runtime.ts";
import {
  createRuntimePreload,
  createSharedCompressionRuntime,
  createSharedPatchRuntime,
  createSharedTrimRuntime,
  type RomSpecificRuntimeAdapter,
} from "../../lib/runtime/workflow-runtime-core.ts";
import {
  configureBrowserSourcePrimitives,
  registerBrowserSourceCleanup,
} from "../../storage/browser/browser-source-primitives.ts";
import { createCleanupOnce } from "../../storage/shared/disposal.ts";
import { registerBrowserTransientOpfsPath } from "../../storage/browser/browser-opfs-cleanup.ts";
import { joinVfsPath } from "../../storage/vfs/path.ts";
import { createVfsPathId } from "../../storage/vfs/path-id.ts";
import {
  createRuntimeOutputFromBytes,
  createRuntimeOutputFromSource,
  createRuntimeOutputFromVfs,
  getRuntimeOutputStorage,
  readRuntimeOutputBlob,
  readRuntimeOutputFile,
} from "../../storage/vfs/runtime-output.ts";
import type {
  RuntimePublicOutputAdapter,
  RuntimeWorkerIo,
  WorkflowRuntime,
} from "../../types/workflow-runtime-adapter.ts";
import { requestBrowserOpfsStorage } from "../../workers/protocol/browser-opfs-worker-client.ts";
import { noteRomWeaverIoBatch, waitForRomWeaverShutdown } from "../../workers/rom-weaver/runner-control.ts";
import { WORKER_OPFS_MOUNTPOINT } from "../../workers/shared/worker-storage/storage-layout.ts";
import { triggerBrowserDownload } from "./browser-download.ts";
import type { ParsedIngestRomAsset } from "../../types/ingest.ts";
import type { BrowserIdentifyPack } from "./identify-packs.ts";
import { createBrowserRuntimeVfsIo } from "./browser-runtime-vfs.ts";
import { stageHackLinks } from "./stage-hack-links.ts";
import { createBrowserArchiveRuntime, stageArchiveInputs } from "./workflow-runtime-archive.ts";
import { createBrowserChdRuntime, stripPrimaryChdTrackSuffix } from "./workflow-runtime-chd.ts";
import { createBrowserPbpRuntime } from "./workflow-runtime-pbp.ts";
import { createBrowserDcpApply } from "./workflow-runtime-dcp.ts";
import { createBrowserDiscFormatsRuntime } from "./workflow-runtime-disc-formats.ts";
import { browserVfs } from "./workflow-runtime-vfs-cleanup.ts";
import { ROM_WEAVER_WEAVE_FILE_NAMES } from "../../wasm/generated/rom-weaver-format-metadata.ts";

type BrowserWeaveCreateInput = Parameters<NonNullable<NonNullable<WorkflowRuntime["weave"]>["create"]>>[0];

const logger = createLogger("weave-parse");

const stageWeaveCreateInputs = async ({
  weaveRom,
  msu1Files,
  signal,
  staged,
  logLevel,
  onLog,
  patches,
  rom,
  workerIo,
}: Pick<BrowserWeaveCreateInput, "weaveRom" | "patches" | "rom" | "msu1Files" | "signal"> & {
  staged: Array<{ cleanup: () => Promise<void> }>;
  logLevel: BrowserWeaveCreateInput["logLevel"];
  onLog: BrowserWeaveCreateInput["onLog"];
  workerIo: RuntimeWorkerIo;
}) => {
  const pathPrefixRoot = `weave-create-${createVfsPathId()}`;
  const stage = async (
    source: { source: unknown; fileName?: string },
    pathPrefix: string,
    fallbackFileName: string,
  ) => {
    const stagedSource = await workerIo.stageSource({
      fallbackFileName,
      pathPrefix: `${pathPrefixRoot}/${pathPrefix}`,
      pathPrefixInPath: true,
      scope: "archive",
      source: source.source,
      trace: { logLevel, onLog },
    });
    staged.push(stagedSource);
    return stagedSource.filePath;
  };
  const romPath = rom ? await stage(rom, "weave-rom", rom.fileName || "rom.bin") : undefined;
  const weaveRomPath = weaveRom ? await stage(weaveRom, "weave-weave-rom", weaveRom.fileName || "rom.bin") : undefined;
  const patchPaths: string[] = [];
  for (const [index, patch] of patches.entries()) {
    patchPaths.push(await stage(patch, `weave-patch-${index + 1}`, patch.fileName || `patch-${index + 1}.bin`));
  }
  const msu1Paths: string[] = [];
  if (msu1Files?.length) {
    const { openMsu1Files } = await import("./browser-msu1-api.ts");
    const opened = await openMsu1Files({ files: msu1Files, logLevel, signal });
    staged.push({ cleanup: opened.dispose });
    for (const [index, file] of opened.sources.entries()) {
      msu1Paths.push(await stage({ source: file }, `msu1-${index}`, file.name));
    }
  }
  return {
    weaveRomPath,
    inputPaths: [...(romPath ? [romPath] : []), ...(weaveRomPath ? [weaveRomPath] : []), ...patchPaths, ...msu1Paths],
    msu1Paths,
    patchPaths,
    romPath,
  };
};

const getBrowserDestinationHandle = (destination: unknown) => {
  if (!destination || typeof destination === "string") return undefined;
  if (typeof destination === "object" && "createWritable" in destination) return destination as FileSystemFileHandle;
  if (typeof destination === "object" && "fileHandle" in destination)
    return (destination as { fileHandle?: FileSystemFileHandle }).fileHandle;
  return undefined;
};

const getBrowserDestinationInteractive = (destination: unknown) =>
  !!destination && typeof destination === "object" && "interactive" in destination && destination.interactive === true;

const getBrowserDestinationFileName = (destination: unknown) => {
  if (!destination || typeof destination !== "object" || !("fileName" in destination)) return "";
  const fileName = (destination as { fileName?: unknown }).fileName;
  return typeof fileName === "string" ? fileName.trim() : "";
};

const createBrowserPublicOutputAdapter = (): RuntimePublicOutputAdapter => ({
  getBlob: (output) => readRuntimeOutputBlob(output),
  getFile: (output) => readRuntimeOutputFile(output),
  getSize: (output) => output.size,
  getStorage: (output) => getRuntimeOutputStorage(output),
  saveAs: async (output, destination) => {
    const fileHandle = getBrowserDestinationHandle(destination);
    const fileName = getBrowserDestinationFileName(destination);
    const interactive = getBrowserDestinationInteractive(destination);
    if (fileHandle || fileName || interactive || destination == null) {
      await output.saveAs(
        fileHandle || (fileName || interactive ? { fileName: fileName || undefined, interactive } : undefined),
      );
      return;
    }
    const blob = await readRuntimeOutputBlob(output);
    await triggerBrowserDownload(blob, output.fileName);
  },
});

const selectsSameSlugs = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((slug) => right.includes(slug));

type IngestRunInput = Parameters<NonNullable<NonNullable<WorkflowRuntime["ingest"]>["run"]>>[0];

/**
 * Stage the identify work for one ingest: which ROM members to look at, and
 * which title packs to fetch for them.
 *
 * A decompression-free probe always runs first: it returns the container's
 * member list and the platform decoded from the actual bytes, which outranks
 * the file extension for routing. Extension hints still widen the set, and the
 * OpenGood fallback stays the last resort when every signal fails.
 */
const prepareIngestIdentify = async ({
  fileName,
  logLevel,
  onLog,
  onProgress,
  signal,
  sourcePath,
  knownInputPaths,
  identifyBounded = true,
}: {
  fileName: string;
  identifyBounded?: boolean;
  logLevel?: IngestRunInput["logLevel"];
  onLog?: IngestRunInput["onLog"];
  onProgress?: IngestRunInput["onProgress"];
  signal?: AbortSignal;
  sourcePath: string;
  knownInputPaths?: string[];
}): Promise<{
  entryNames: string[];
  identifyRetry?: Promise<boolean>;
  packs: BrowserIdentifyPack[];
  unavailable?: string;
}> => {
  const trace = { logLevel, namespace: "runtime:browser-workflow", onLog };
  let entryNames: string[] = [];
  let resumePausedWarmup: (() => void) | undefined;
  let identifyRetry: Promise<boolean> | undefined;
  try {
    let hints: Parameters<typeof loadIdentifyPackSelection>[0] = { fileName };
    const extensionSlugs = selectIdentifySlugs(hints);
    const reportSelectedPlatforms = (platforms: string[]) => {
      onProgress?.({
        message:
          platforms.length === 1
            ? `Loading ${platforms[0]} identification data…`
            : `Loading identification data for ${platforms.length} systems…`,
      });
    };
    // A well-named ROM can fetch its likely pack while the byte probe verifies
    // that routing. A mislabeled ROM discards this result and uses the probe.
    pauseOfflineWarmup();
    resumePausedWarmup = resumeOfflineWarmup;
    const extensionSelection = extensionSlugs.length
      ? loadIdentifyPackSelection(hints, reportSelectedPlatforms).then(
          (selection) => ({ selection }),
          (error: unknown) => ({ error }),
        )
      : undefined;
    // Index, catalog, router, and pack downloads gate local checksumming and queued Apply, so the
    // wait is bounded; on timeout the lookup is skipped and the download keeps filling its cache.
    const bounded = async <T>(work: Promise<T>): Promise<T> => {
      if (!identifyBounded) return waitForIdentifyDownload(work, signal);
      const result = await boundIdentifyWait<T, { timedOut: string }>(work, "ROM identify data", (timedOut) => ({
        timedOut,
      }));
      if (result && typeof result === "object" && "timedOut" in result && typeof result.timedOut === "string") {
        // The pack download keeps running in the background; keep the warm-up held until it settles.
        const resume = resumePausedWarmup;
        resumePausedWarmup = undefined;
        if (resume) void work.then(resume, resume);
        // The extension-selection work resolves `{ error }` instead of rejecting.
        identifyRetry = work.then(
          (settled) => !(settled && typeof settled === "object" && "error" in settled),
          () => false,
        );
        throw new Error(result.timedOut);
      }
      return result as T;
    };
    // Always probe: the platform the probe reports (decoded from the actual
    // bytes) outranks the file extension for routing, and a mislabeled or
    // unknown extension must not silently fall back to the cartridge packs.
    onProgress?.({ message: "Inspecting the input…" });
    try {
      const probe = await runRomWeaverProbeWorker(
        { knownInputPaths, logLevel, romFilter: true, signal, sourcePath },
        undefined,
        onLog,
      );
      entryNames = probe.entries.map((entry) => entry.filename || entry.fileName || entry.name || "").filter(Boolean);
      hints = { entryNames, fileName, ...(probe.platform ? { platform: probe.platform } : {}) };
    } catch (error) {
      // A probe failure only costs precision here - the ingest itself still runs.
      emitTraceLog(trace, "ROM identify probe failed; widening the identify pack selection", {
        error: error instanceof Error ? error.message : String(error),
        fileName,
      });
    }
    emitTraceLog(trace, "loading ROM identify packs", {
      entryCount: entryNames.length,
      fileName,
      slugs: selectIdentifySlugs(hints),
    });
    // Move the packs this run could need to the front of the offline warm-up,
    // and hold the warm-up while the run's own downloads are in flight.
    void identifyGroupIdsForHints(hints).then((groupIds) => {
      if (groupIds.length) bumpOfflineWarmupPriority({ groupIds, kind: "identify-groups" });
    });
    const loadSelection = async () => {
      const selectedSlugs = selectIdentifySlugs(hints);
      if (extensionSelection && selectsSameSlugs(extensionSlugs, selectedSlugs)) {
        const settled = await bounded(extensionSelection);
        if ("error" in settled) throw settled.error;
        return settled.selection;
      }
      return await bounded(loadIdentifyPackSelection(hints, reportSelectedPlatforms));
    };
    const selection = await loadSelection();
    return {
      entryNames,
      packs: selection.packs,
      unavailable: selection.unavailableReason,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    emitTraceLog(trace, "ROM identify data unavailable; continuing without title lookup", { error: reason, fileName });
    return { entryNames, packs: [], unavailable: reason, ...(identifyRetry ? { identifyRetry } : {}) };
  } finally {
    resumePausedWarmup?.();
  }
};

type IngestDiscAsset = { discGroupId?: string; gdiText?: string };

// Whether a track belongs to a disc whose sheet is a `.gdi` (a GD-ROM), from the same ingest result.
const isGdiDiscTrack = (track: IngestDiscAsset, assets: readonly IngestDiscAsset[]): boolean =>
  assets.some((asset) => !!asset.gdiText && asset.discGroupId === track.discGroupId);

type IdentifiableAsset = { identification?: { status?: string }; kind?: string };

// Whether no asset was identified, or a ROM asset (not a disc sheet) is still unidentified.
const hasUnmatchedRomAsset = (assets: readonly IdentifiableAsset[]): boolean =>
  assets.length === 0 ||
  assets.some(
    (asset) => isChecksummableInputAsset(asset) && (!asset.identification || asset.identification.status === "unknown"),
  );

// Partly unavailable identify data is only reported when it can still change an answer.
const unavailableIdentifyReason = (
  identifyPacks: { packs: readonly unknown[]; unavailable?: string },
  assets: readonly IdentifiableAsset[],
): string | undefined => {
  if (!identifyPacks.unavailable) return undefined;
  return !identifyPacks.packs.length || hasUnmatchedRomAsset(assets) ? identifyPacks.unavailable : undefined;
};

type IngestTraceContext = Pick<IngestRunInput, "logLevel" | "onLog">;
type StagedIngestSource = Awaited<ReturnType<RuntimeWorkerIo["stageSource"]>>;

// Stage the source, or a source and its companion files side by side. The source always comes first.
const stageIngestInputs = async (
  workerIo: RuntimeWorkerIo,
  {
    companionFiles,
    fileName,
    logLevel,
    onLog,
    source,
  }: Pick<IngestRunInput, "companionFiles" | "fileName" | "logLevel" | "onLog" | "source">,
): Promise<StagedIngestSource[]> => {
  if (!companionFiles?.length)
    return [
      await workerIo.stageSource({
        fallbackFileName: fileName || "input.bin",
        pathPrefix: "ingest-input",
        scope: "archive",
        source,
        trace: { logLevel, onLog },
      }),
    ];
  if (!(source instanceof File)) throw new Error("Companion ingest requires a File source");
  const stagedInputs = await stageArchiveInputs(workerIo, {
    source,
    companionFiles,
    options: { logLevel, onLog },
  });
  return stagedInputs.sources;
};

const stageIdentifyPacks = async (
  workerIo: RuntimeWorkerIo,
  packs: BrowserIdentifyPack[],
  trace: IngestTraceContext,
): Promise<StagedIngestSource[]> => {
  if (!packs.length) return [];
  return workerIo.stageSources(
    packs.map((pack, index) => ({
      fallbackFileName: pack.fileName,
      pathPrefix: `identify-pack-${index + 1}`,
      pathPrefixInPath: true as const,
      scope: "checksum" as const,
      source: pack.blob,
      trace,
    })),
  );
};

// The options the caller set. An absent option stays out of the command, so the engine applies its default.
const ingestSelectionOptions = (
  {
    checksumAlgorithms,
    interactiveSelectionEnabled,
    select,
    splitBin,
  }: Pick<IngestRunInput, "checksumAlgorithms" | "interactiveSelectionEnabled" | "select" | "splitBin">,
  identifySelection: string[],
) => {
  const selectedEntries = select?.length ? select : identifySelection;
  return {
    ...(checksumAlgorithms?.length ? { checksumAlgorithms } : {}),
    ...(selectedEntries.length ? { select: selectedEntries } : {}),
    ...(typeof interactiveSelectionEnabled === "boolean" ? { interactiveSelectionEnabled } : {}),
    ...(typeof splitBin === "boolean" ? { splitBin } : {}),
  };
};

// Archive-relative member path (folders kept) so the UI can name exactly which
// member inside a container was identified.
const assignMemberPaths = (assets: ParsedIngestRomAsset[], outputRootPath: string) => {
  const memberPathPrefix = `${outputRootPath.replace(/\/+$/u, "")}/`;
  for (const asset of assets) {
    if (asset.copiedInPlace || !asset.path.startsWith(memberPathPrefix)) continue;
    const memberPath = asset.path.slice(memberPathPrefix.length);
    if (memberPath) asset.memberPath = memberPath;
  }
};

const toIngestWorkerOutput = (
  asset: ParsedIngestRomAsset,
  assets: readonly ParsedIngestRomAsset[],
  cleanup: (() => Promise<void>) | undefined,
): Parameters<RuntimeWorkerIo["createWorkerOutput"]>[0] => {
  // Rebase a split CD's primary track ("Game (Track 1).bin" -> "Game.bin") to match the
  // descend/extract runtimes, which strip the same suffix; ingest emits the raw name. A
  // GD-ROM keeps it: its `.gdi` names every track file, the first included.
  const isRebasedPrimaryTrack = asset.trackNumber === 1 && !isGdiDiscTrack(asset, assets);
  return {
    checksums: asset.checksums,
    checksumVariants: asset.checksumVariants,
    cleanup,
    ...(asset.cueText ? { cueText: asset.cueText } : {}),
    ...(asset.discGroupId ? { discGroupId: asset.discGroupId } : {}),
    fileName: isRebasedPrimaryTrack ? stripPrimaryChdTrackSuffix(asset.fileName) : asset.fileName,
    filePath: asset.path,
    ...(asset.gdiText ? { gdiText: asset.gdiText } : {}),
    romType: romTypeFromEmittedFile({
      discFormat: asset.discFormat,
      platform: asset.platform,
      recommendedFormat: asset.recommendedFormat,
      chdCreateMode: asset.chdCreateMode,
    }),
    size: asset.sizeBytes,
    ...(typeof asset.trackNumber === "number" ? { trackNumber: asset.trackNumber } : {}),
  };
};

const getIdentifySelection = (identifyAll: boolean | undefined, select: string[] | undefined, entryNames: string[]) =>
  identifyAll && !select?.length ? entryNames : [];

/** The identify packs to read and the input's name. Each is left out when there is none. */
const toIngestNameOptions = (packs: Array<{ filePath: string }>, fileName: string | undefined) => ({
  ...(packs.length ? { databasePaths: packs.map((entry) => entry.filePath) } : {}),
  // The caller's name, not `stagedSource.fileName`: staging rewrites `:` to `_`.
  ...(fileName ? { inputName: fileName } : {}),
});

// Ingest a staged source and adopt extracted leaves as path-backed outputs. Bare ROMs are checksummed
// in place and produce no output leaf.
const createBrowserIngestRuntime = (workerIo: RuntimeWorkerIo): WorkflowRuntime["ingest"] => ({
  run: async ({
    source,
    companionFiles,
    fileName,
    checksumAlgorithms,
    identify,
    identifyAllRomEntries,
    includeHackLinks,
    identifyBounded,
    preserveNestedFormats,
    select,
    interactiveSelectionEnabled,
    splitBin,
    threads,
    logLevel,
    onLog,
    onProgress,
    signal,
  }) => {
    const stagedInputs = await stageIngestInputs(workerIo, { companionFiles, fileName, logLevel, onLog, source });
    const stagedSource = stagedInputs[0];
    if (!stagedSource) throw new Error("Ingest source was not staged");
    const staged = [...stagedInputs];
    const outputScope = createRomWeaverOutputScope();
    try {
      const identifyPacks =
        identify === false
          ? { entryNames: [], identifyRetry: undefined, packs: [], unavailable: undefined }
          : await prepareIngestIdentify({
              fileName: fileName || "input.bin",
              logLevel,
              onLog,
              onProgress,
              signal,
              sourcePath: stagedSource.filePath,
              knownInputPaths: stagedInputs.map((entry) => entry.filePath),
              identifyBounded,
            });
      /* Identifying an archive must answer for EVERY ROM member, so the selection
       is made here instead of being left to the interactive host prompt - which
       an identify run has no answer for and would cancel. */
      const identifySelection = getIdentifySelection(identifyAllRomEntries, select, identifyPacks.entryNames);
      const stagedPacks = await stageIdentifyPacks(workerIo, identifyPacks.packs, { logLevel, onLog });
      staged.push(...stagedPacks);
      const hackLinks = stagedPacks.length ? await stageHackLinks(workerIo, { includeHackLinks, signal }) : [];
      staged.push(...hackLinks);
      const result = await invokeRomWeaverIngestWorker(
        {
          preserveNestedFormats,
          ...ingestSelectionOptions(
            { checksumAlgorithms, interactiveSelectionEnabled, select, splitBin },
            identifySelection,
          ),
          ...toIngestNameOptions(stagedPacks, fileName),
          hackLinksPath: hackLinks[0]?.filePath,
          knownInputPaths: staged.map((entry) => entry.filePath),
          logLevel,
          outDirPath: outputScope.rootPath,
          signal,
          sourcePath: stagedSource.filePath,
          threads,
        },
        onProgress,
        onLog,
      );
      assignMemberPaths(result.assets, outputScope.rootPath);
      const extractedAssets = result.assets.filter((asset) => !asset.copiedInPlace);
      const extractedPatches = result.patches.filter((patch) => patch.leafPath !== stagedSource.filePath);
      const outputCleanups = await outputScope.createOutputCleanups(
        [...extractedAssets.map((asset) => asset.path), ...extractedPatches.map((patch) => patch.leafPath)],
        (filePath) => browserVfs.remove(filePath),
      );
      const outputs = await Promise.all(
        extractedAssets.map((asset, index) =>
          workerIo.createWorkerOutput(
            toIngestWorkerOutput(asset, extractedAssets, outputCleanups[index]),
            asset.fileName,
            "ingest worker did not return browser output",
          ),
        ),
      );
      // Adopt each ARCHIVE patch leaf (extracted into the worker OPFS mount) as a path-backed output so
      // the patch-staging path reuses the same PublicOutput→PatchFileInstance bridge. A bare patch's
      // leaf IS the staged source (cleaned up in `finally`), so it is skipped - the caller keeps its
      // own dropped file and only consumes the descriptor's metadata.
      const patchOutputs = await Promise.all(
        extractedPatches.map((patch, index) =>
          workerIo.createWorkerOutput(
            {
              cleanup: outputCleanups[extractedAssets.length + index],
              fileName: patch.fileName,
              filePath: patch.leafPath,
              size: patch.sizeBytes,
            },
            patch.fileName,
            "ingest worker did not return browser patch output",
          ),
        ),
      );
      const identifyUnavailable = unavailableIdentifyReason(identifyPacks, result.assets);
      return {
        ...(identifyUnavailable ? { identifyUnavailable } : {}),
        ...(identifyPacks.identifyRetry ? { identifyRetry: identifyPacks.identifyRetry } : {}),
        outputs,
        patchOutputs,
        result,
      };
    } catch (error) {
      await outputScope.cleanup().catch(() => undefined);
      throw error;
    } finally {
      await Promise.all(staged.map((entry) => entry.cleanup().catch(() => undefined)));
    }
  },
});

type WeaveParseWorkerResult = Awaited<ReturnType<typeof invokeRomWeaverWeaveParseWorker>>;

const collectExtractedPaths = (result: WeaveParseWorkerResult): Set<string> => {
  const extractedPaths = new Set<string>();
  if (result.romSource?.kind === "extracted") extractedPaths.add(result.romSource.extractedPath);
  for (const patchSource of result.patchSources) {
    if (patchSource.source.kind === "extracted") extractedPaths.add(patchSource.source.extractedPath);
  }
  for (const source of result.msu1Sources ?? []) {
    if (source.kind === "extracted") extractedPaths.add(source.extractedPath);
  }
  return extractedPaths;
};

const openExtractedWeaveFile = async (extractedPath: string): Promise<File> => {
  const storedFile = await browserVfs.getFile?.(extractedPath);
  if (!storedFile) throw new Error(`Weave file is not available: ${extractedPath}`);
  const file = new File([storedFile], getPathBaseName(extractedPath, "weave-entry.bin"), {
    lastModified: storedFile.lastModified,
    type: storedFile.type || "application/octet-stream",
  });
  Object.defineProperty(file, "filePath", { value: extractedPath });
  return file;
};

// Parse a rom-weaver-weave.json source (plain/compressed/archive). Weaved ROM/patch leaves land under
// a unique per-parse OPFS scope. Disk-backed File views carry their path into the normal drop pipeline;
// final workflow ownership releases each member and removes the scope after the last member is gone.
const createBrowserWeaveRuntime = (
  workerIo: RuntimeWorkerIo,
  jsonFileName: string = ROM_WEAVER_WEAVE_FILE_NAMES.weave,
): NonNullable<WorkflowRuntime["weave"]> => ({
  create: async ({
    rom,
    weaveRom,
    msu1Files,
    patches,
    weaveFileName,
    logLevel,
    onLog,
    onProgress,
    signal,
    ...options
  }) => {
    const staged: Array<{ cleanup: () => Promise<void> }> = [];
    const createdOutputs: Array<{ dispose: () => Promise<void> }> = [];
    const outputScope = createRomWeaverOutputScope();
    try {
      const { weaveRomPath, inputPaths, patchPaths, romPath, msu1Paths } = await stageWeaveCreateInputs({
        staged,
        signal,
        msu1Files,
        weaveRom,
        logLevel,
        onLog,
        patches,
        rom,
        workerIo,
      });
      const outputPath = outputScope.selectOutputPath("", jsonFileName, inputPaths);
      // The weave name comes from the caller (its extension picks the archive
      // format); only its base name is honored so it stays inside the mount.
      const weaveBaseName = weaveFileName
        ? getPathBaseName(weaveFileName, jsonFileName.replace(/\.json$/, ".zip"))
        : undefined;
      const weavePath = weaveBaseName
        ? outputScope.selectOutputPath("", weaveBaseName, [...inputPaths, outputPath])
        : undefined;
      const result = await invokeRomWeaverWeaveCreateWorker(
        {
          ...options,
          weavePath,
          weaveRomPath,
          msu1Paths,
          knownInputPaths: inputPaths,
          logLevel,
          outputPath,
          patchBases: patches.map((patch) => patch.basis || "auto"),
          patchAuthors: patches.map((patch) => patch.author || ""),
          patchDescriptions: patches.map((patch) => patch.description || ""),
          patchHeaders: patches.map((patch) => patch.header || "auto"),
          patchInputs: patches.map((patch) => patch.input || null),
          patchInputChecks: patches.map((patch) => patch.inputChecks || ""),
          patchTargets: patches.map((patch) => patch.target || null),
          patchIds: patches.map((patch) => patch.id || ""),
          patchLabels: patches.map((patch) => patch.label || ""),
          patchNames: patches.map((patch) => patch.name || ""),
          patchOptionals: patches.map((patch) => patch.optional === true),
          patchOutputChecks: patches.map((patch) => patch.outputChecks || ""),
          patchVersions: patches.map((patch) => patch.version || ""),
          patchPaths,
          romPath,
          signal,
        },
        onProgress,
        onLog,
      );
      const outputCleanups = await outputScope.createOutputCleanups(
        [result.weavePath, ...(result.archivePath ? [result.archivePath] : [])],
        (filePath) => browserVfs.remove(filePath),
      );
      const weaveOutput = await createRuntimeOutputFromVfs(
        browserVfs,
        result.weavePath,
        getPathBaseName(result.weavePath, ROM_WEAVER_WEAVE_FILE_NAMES.weave),
        { cleanup: outputCleanups[0] },
      );
      createdOutputs.push(weaveOutput);
      const archiveOutput = result.archivePath
        ? await createRuntimeOutputFromVfs(
            browserVfs,
            result.archivePath,
            getPathBaseName(result.archivePath, "rom-weaver-weave.zip"),
            { cleanup: outputCleanups[1] },
          )
        : undefined;
      if (archiveOutput) createdOutputs.push(archiveOutput);
      return { ...(archiveOutput ? { archiveOutput } : {}), weaveOutput, result };
    } catch (error) {
      await Promise.all(createdOutputs.map((output) => output.dispose().catch(() => undefined)));
      await outputScope.cleanup().catch(() => undefined);
      throw error;
    } finally {
      await Promise.all(staged.map((source) => source.cleanup().catch(() => undefined)));
    }
  },
  parse: async ({ source, fileName, logLevel, onLog, onProgress, signal }) => {
    const extractDirPath = joinVfsPath(WORKER_OPFS_MOUNTPOINT, "weave-parse", createVfsPathId());
    const staged = await workerIo.stageSource({
      fallbackFileName: fileName || jsonFileName,
      pathPrefix: "weave-input",
      scope: "archive",
      source,
      trace: { logLevel, onLog },
    });
    const releaseOwnership = registerBrowserTransientOpfsPath(extractDirPath);
    // Deletions are logged with the reason: a later read of a removed file shows up as an intermittent
    // "OPFS prefix file not found", and the order of these lines tells which release raced it.
    const extractDirId = getPathBaseName(extractDirPath, "weave-parse");
    const removeExtractDir = async (reason: string) => {
      logger.debug("removing weave extract dir", { extractDirId, reason });
      await waitForRomWeaverShutdown();
      const response = await requestBrowserOpfsStorage({ action: "remove", filePath: extractDirPath });
      if (!response.success)
        throw new Error(response.error?.message || `Unable to remove OPFS path: ${extractDirPath}`);
      releaseOwnership();
    };
    try {
      const result = await invokeRomWeaverWeaveParseWorker(
        {
          extractDirPath,
          knownInputPaths: [staged.filePath],
          logLevel,
          signal,
          sourcePath: staged.filePath,
        },
        onProgress,
        onLog,
      );
      const extractedPaths = collectExtractedPaths(result);
      const extractedFiles = new Map<string, File>();
      const remainingPaths = new Set(extractedPaths);
      const removeExtractedPath = async (path: string) => {
        logger.debug("releasing weave extracted file", {
          extractDirId,
          extractedPath: path,
          remaining: remainingPaths.size,
        });
        await browserVfs.remove(path).catch(() => undefined);
        remainingPaths.delete(path);
        if (!remainingPaths.size) await removeExtractDir("last extracted file released").catch(() => undefined);
      };
      const extractedCleanups: Array<() => Promise<void>> = [];
      for (const extractedPath of extractedPaths) {
        const file = await openExtractedWeaveFile(extractedPath);
        const release = registerBrowserSourceCleanup(file, () => removeExtractedPath(extractedPath));
        extractedCleanups.push(release);
        extractedFiles.set(extractedPath, file);
      }
      logger.debug("weave extract ready", { extractDirId, files: extractedPaths.size });
      const cleanup = createCleanupOnce(async () => {
        logger.debug("weave cleanup requested", { extractDirId, files: extractedPaths.size });
        await Promise.all(extractedCleanups.map((release) => release()));
        // A file a form still retains stays in the directory. Its final release removes the directory.
        if (!remainingPaths.size) await removeExtractDir("weave cleanup").catch(() => undefined);
      });
      return { cleanup, extractedFiles, result };
    } catch (error) {
      await removeExtractDir("weave parse failed").catch(() => undefined);
      throw error;
    } finally {
      await staged.cleanup().catch(() => undefined);
    }
  },
});

const createBrowserRomSpecificRuntime = (workerIo: RuntimeWorkerIo): RomSpecificRuntimeAdapter => ({
  ...createBrowserChdRuntime(workerIo),
  ...createBrowserPbpRuntime(workerIo),
  ...createBrowserDiscFormatsRuntime(workerIo),
});

const createBrowserCompressionRuntime = (workerIo: RuntimeWorkerIo): WorkflowRuntime["compression"] => {
  const archiveRuntime = createBrowserArchiveRuntime(workerIo);
  const romSpecificRuntime = createBrowserRomSpecificRuntime(workerIo);
  return createSharedCompressionRuntime(archiveRuntime, romSpecificRuntime);
};

const createBrowserPatchRuntime = (workerIo: RuntimeWorkerIo): WorkflowRuntime["patch"] => {
  const sharedPatchRuntime = createSharedPatchRuntime({
    invokeApplyPatchWorker: (input, onProgress, onLog) => invokeRomWeaverPatchApplyWorker(input, onProgress, onLog),
    invokeCreatePatchCandidatesWorker: (input, onProgress, onLog) =>
      invokeRomWeaverCreatePatchCandidatesWorker(input, onProgress, onLog),
    invokeCreatePatchWorker: (input, onProgress, onLog) => invokeRomWeaverCreatePatchWorker(input, onProgress, onLog),
    invokeValidatePatchWorker: (input, onProgress, onLog) =>
      invokeRomWeaverPatchValidateWorker(input, onProgress, onLog),
    workerIo,
    workerOutputFailureMessage: "Patch worker did not return browser output",
  });
  return { ...sharedPatchRuntime, applyDcpPatch: createBrowserDcpApply(workerIo) };
};

const createBrowserTrimRuntime = (workerIo: RuntimeWorkerIo): WorkflowRuntime["trim"] =>
  createSharedTrimRuntime({
    invokeTrimWorker: (input, onProgress, onLog) => invokeRomWeaverTrimWorker(input, onProgress, onLog),
    workerIo,
    workerOutputFailureMessage: "Trim worker did not return browser output",
  });

const createBrowserCheatRuntime = (workerIo: RuntimeWorkerIo): NonNullable<WorkflowRuntime["cheat"]> => ({
  run: async ({ exportPatches, records, signal, source }) => {
    const staged = await workerIo.stageSource({
      fallbackFileName: "cheat-target.bin",
      pathPrefix: "cheat-target",
      scope: "apply",
      source,
    });
    try {
      const result = await invokeRomWeaverCheatWorker({
        exportPatches,
        inputPath: staged.filePath,
        knownInputPaths: [staged.filePath],
        records,
        signal,
      });
      return result;
    } finally {
      await staged.cleanup().catch(() => undefined);
    }
  },
});

const createBrowserChecksumRuntime = (workerIo: RuntimeWorkerIo): WorkflowRuntime["checksum"] => ({
  run: async ({ source, fileName, ...options }) => {
    const staged = await workerIo.stageSource({
      fallbackFileName: fileName,
      pathPrefix: "checksum-input",
      scope: "checksum",
      source,
    });
    try {
      return await invokeRomWeaverChecksumWorker({ ...options, sourcePath: staged.filePath });
    } finally {
      await staged.cleanup();
    }
  },
});

const createBrowserRuntime = (): WorkflowRuntime => {
  configureBrowserSourcePrimitives();
  const workerIo = createBrowserRuntimeVfsIo({
    mountPoint: WORKER_OPFS_MOUNTPOINT,
    vfs: browserVfs,
  });
  const weave = createBrowserWeaveRuntime(workerIo);
  return {
    binary: {
      assertSource: assertBrowserBinarySource,
    },
    weave,
    bundle: createBundleRuntime(createBrowserWeaveRuntime(workerIo, ROM_WEAVER_WEAVE_FILE_NAMES.bundle)),
    cheat: createBrowserCheatRuntime(workerIo),
    checksum: createBrowserChecksumRuntime(workerIo),
    compression: createBrowserCompressionRuntime(workerIo),
    ingest: createBrowserIngestRuntime(workerIo),
    name: "browser",
    noteIoBatch: noteRomWeaverIoBatch,
    output: {
      createBytes: (bytes, fileName) =>
        createRuntimeOutputFromBytes(browserVfs, bytes, fileName, {
          pathPrefix: "runtime-bytes",
        }),
      createSource: (source, fileName) =>
        createRuntimeOutputFromSource(browserVfs, source, fileName, {
          pathPrefix: "runtime-source",
        }),
    },
    patch: createBrowserPatchRuntime(workerIo),
    preload: createRuntimePreload(),
    publicOutput: createBrowserPublicOutputAdapter(),
    sidecars: {},
    trim: createBrowserTrimRuntime(workerIo),
    useBlobOutput: true,
    vfs: browserVfs,
    workerIo,
  };
};

const browserRuntime = createBrowserRuntime();

export { browserRuntime, createBrowserRuntime };
