import { ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY } from "../../lib/compression/container-format-registry.ts";
import { parseGdiFileReferences, replaceGdiFileReferences } from "../../workers/protocol/gdi-file-utils.ts";
import { replaceCuePatchFileName } from "../../lib/input/rom-specific-file-utils.ts";
import { getPathBaseName } from "../../lib/path-utils.ts";
import { createRomWeaverOutputScope } from "../../lib/runtime/run-output-paths.ts";
import {
  invokeRomWeaverCompressionCreateWorker,
  normalizeCodecEntries,
} from "../../lib/runtime/wasm-command-runtime.ts";
import type { RomSpecificRuntimeAdapter } from "../../lib/runtime/workflow-runtime-core.ts";
import type { RuntimeWorkerIo } from "../../types/workflow-runtime-adapter.ts";
import {
  getBrowserVirtualFileSource,
  updateBrowserVirtualFileSource,
} from "../../workers/protocol/browser-virtual-files.ts";
import { readStagedCueText } from "./disc-sheet-staging.ts";
import { ROM_WEAVER_CHD_CREATE_MODES } from "../../wasm/generated/rom-weaver-format-metadata.ts";
import { parseCueFile, replaceCueFileReferences } from "../../workers/protocol/cue-file-utils.ts";
import {
  emitBrowserWorkflowTrace,
  getPathDirectory,
  joinPath,
  normalizeEntryPath,
  uniqueNonEmptyStrings,
} from "./workflow-runtime-helpers.ts";
import { browserVfs, writeTextToBrowserVfs } from "./workflow-runtime-vfs-cleanup.ts";

const CHD_ROM_SPECIFIC_FORMAT = ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY.chd;

const stripPrimaryChdTrackSuffix = (fileName: string): string => fileName.replace(/ \(Track 0*1\)(?=\.bin$)/i, "");

// `chd-<mode>` for a known mode (or a `chd-` prefixed one); aliases such as `ld` resolve to their
// canonical mode from the Rust table, and anything else is the auto-detecting `chd`.
const CHD_MODE_PREFIX = "chd-";
const getChdCreateFormat = (requestedMode: string): string => {
  const mode = requestedMode.startsWith(CHD_MODE_PREFIX) ? requestedMode.slice(CHD_MODE_PREFIX.length) : requestedMode;
  const canonical = Object.hasOwn(ROM_WEAVER_CHD_CREATE_MODES, mode)
    ? ROM_WEAVER_CHD_CREATE_MODES[mode as keyof typeof ROM_WEAVER_CHD_CREATE_MODES]
    : undefined;
  return canonical ? `${CHD_MODE_PREFIX}${canonical}` : "chd";
};

const rewriteStagedCue = async (cuePath: string, rewrite: (contents: string) => string) => {
  const contents = await readStagedCueText(cuePath);
  const updatedContents = rewrite(contents);
  if (updatedContents === contents) return;
  if (getBrowserVirtualFileSource(cuePath)) {
    updateBrowserVirtualFileSource(
      cuePath,
      new Blob([updatedContents], { type: /\.gdi$/i.test(cuePath) ? "text/plain" : "application/x-cue" }),
    );
    return;
  }
  await writeTextToBrowserVfs(cuePath, updatedContents);
};

const resolveCueSidecarPath = (cuePath: string, referencedName: string): string => {
  const normalizedName = String(referencedName || "").trim();
  if (!normalizedName) return "";
  // Absolute references already point at the staged file.
  if (normalizedName.startsWith("/") || normalizedName.startsWith("\\")) return normalizedName;
  return joinPath(getPathDirectory(cuePath), getPathBaseName(normalizedName, normalizedName));
};

// The guest inode tree MUST include the cue's referenced tracks before WASI starts.
// knownInputPaths makes them visible to spawned threads, which open their bytes through the OPFS proxy.
const collectCueSidecarPaths = async (cuePath: string): Promise<string[]> => {
  const normalizedCuePath = String(cuePath || "").trim();
  if (!(normalizedCuePath && /\.(cue|gdi)$/i.test(normalizedCuePath))) return [];
  const contents = await readStagedCueText(normalizedCuePath).catch(() => "");
  if (!contents) return [];
  const references = /\.gdi$/i.test(normalizedCuePath)
    ? parseGdiFileReferences(contents).map(normalizeEntryPath)
    : parseCueFile(contents).files.map((file) => file.name);
  const sidecarPaths: string[] = [];
  for (const reference of references) {
    const sidecarPath = resolveCueSidecarPath(normalizedCuePath, reference);
    if (!sidecarPath || sidecarPath === normalizedCuePath) continue;
    // A referenced track is available if it is on OPFS or registered as a virtual input.
    const exists =
      !!getBrowserVirtualFileSource(sidecarPath) || !!(await browserVfs.stat(sidecarPath).catch(() => null));
    if (exists) sidecarPaths.push(sidecarPath);
  }
  return uniqueNonEmptyStrings(sidecarPaths);
};

type ChdCreateInput = Parameters<NonNullable<RomSpecificRuntimeAdapter["createChd"]>>[0];
type ChdTraceContext = Pick<ChdCreateInput, "logLevel" | "onLog">;
type StagedChdSource = Awaited<ReturnType<RuntimeWorkerIo["stageSource"]>>;

const stageChdImageSources = async (
  workerIo: RuntimeWorkerIo,
  imageFiles: ChdCreateInput["imageFiles"],
  trace: ChdTraceContext,
): Promise<StagedChdSource[]> => {
  if (!imageFiles?.length) return [];
  return workerIo.stageSources(
    imageFiles.map((entry, index) => ({
      fallbackFileName: entry.fileName || `track-${index + 1}.bin`,
      pathPrefix: `${CHD_ROM_SPECIFIC_FORMAT.pathPrefix.sidecar}-${index + 1}`,
      scope: CHD_ROM_SPECIFIC_FORMAT.scope,
      source: entry.source,
      trace,
    })),
  );
};

// Rewrite a staged `.cue` or `.gdi` so its tracks name the separately staged files.
const pointSheetAtStagedTracks = async (
  sheetPath: string,
  stagedImageSources: StagedChdSource[],
  imageFiles: ChdCreateInput["imageFiles"],
): Promise<void> => {
  const isGdi = /\.gdi$/i.test(sheetPath);
  if (!(isGdi || /\.cue$/i.test(sheetPath))) return;
  if (!isGdi && stagedImageSources.length === 1) {
    // The cue is the main input and its track staged separately. Staging can land the track on
    // a collision-suffixed path (e.g. `disc-2.bin`) that no longer matches the name the cue
    // references, so point the cue at the staged file or the disc-layout read fails with
    // "No such file or directory (os error 44)".
    const stagedImagePath = stagedImageSources[0]?.filePath || "";
    if (stagedImagePath)
      await rewriteStagedCue(sheetPath, (contents) => replaceCuePatchFileName(contents, stagedImagePath));
    return;
  }
  const stagedTracks = new Map(
    stagedImageSources.map((entry, index) => [
      getPathBaseName(imageFiles?.[index]?.fileName || entry.fileName).toLowerCase(),
      entry.filePath,
    ]),
  );
  const replaceReferences = isGdi ? replaceGdiFileReferences : replaceCueFileReferences;
  await rewriteStagedCue(sheetPath, (contents) =>
    replaceReferences(contents, (name) => stagedTracks.get(getPathBaseName(name).toLowerCase())),
  );
};

const isolateStagedCue = async (
  stagedCuePath: string,
  isolatedRootPath: string,
  trace: ChdTraceContext,
): Promise<string> => {
  const isolatedCuePath = joinPath(isolatedRootPath, getPathBaseName(stagedCuePath, "disc.cue"));
  await writeTextToBrowserVfs(isolatedCuePath, await readStagedCueText(stagedCuePath));
  emitBrowserWorkflowTrace(trace, "chd cue isolated from staged siblings", {
    cuePath: isolatedCuePath,
    stagedCuePath,
  });
  return isolatedCuePath;
};

const hydrateCueSidecars = async (cuePath: string, stagedInputPaths: string[], trace: ChdTraceContext) => {
  const sidecarPaths = await collectCueSidecarPaths(cuePath);
  for (const sidecarPath of sidecarPaths) {
    if (!stagedInputPaths.includes(sidecarPath)) stagedInputPaths.push(sidecarPath);
  }
  emitBrowserWorkflowTrace(trace, "chd cue sidecars hydrated", { cuePath, sidecarPaths });
};

// Resolve the path the engine compresses. That is the source, or the disc sheet once it names
// its staged tracks. Every file the engine must see is added to `stagedInputPaths`.
const prepareChdInputSheet = async ({
  cueFilePath,
  imageFiles,
  isolatedRootPath,
  requestedMode,
  sourcePath,
  stagedImageSources,
  stagedInputPaths,
  trace,
}: Pick<ChdCreateInput, "cueFilePath" | "imageFiles"> & {
  isolatedRootPath: string;
  requestedMode: string;
  sourcePath: string;
  stagedImageSources: StagedChdSource[];
  stagedInputPaths: string[];
  trace: ChdTraceContext;
}): Promise<string> => {
  let chdInputPath = sourcePath;
  const normalizedCueFilePath = String(cueFilePath || "").trim();
  if (normalizedCueFilePath) {
    if (!stagedInputPaths.includes(normalizedCueFilePath)) stagedInputPaths.push(normalizedCueFilePath);
    chdInputPath = normalizedCueFilePath;
    if (sourcePath !== normalizedCueFilePath) {
      await rewriteStagedCue(normalizedCueFilePath, (contents) => replaceCuePatchFileName(contents, sourcePath));
    }
  } else if (stagedImageSources.length > 0) {
    await pointSheetAtStagedTracks(chdInputPath, stagedImageSources, imageFiles);
  }
  // A cue now pointing at its staged tracks by absolute path is compressed from a private directory:
  // GD-ROM layout reads prefer a `.gdi` of the same stem beside the cue, and the shared staging
  // directory can still hold another disc's retained `disc-2.gdi` whose tracks are gone. A `cd`
  // layout never looks for that `.gdi`, so it keeps the staged cue.
  if (
    requestedMode !== "cd" &&
    /\.cue$/i.test(chdInputPath) &&
    !normalizedCueFilePath &&
    stagedImageSources.length > 0
  ) {
    const isolatedCuePath = await isolateStagedCue(chdInputPath, isolatedRootPath, trace);
    chdInputPath = isolatedCuePath;
    stagedInputPaths.push(isolatedCuePath);
  }

  // Disc sheets MUST hydrate every referenced track before worker threads read the layout.
  if (/\.(cue|gdi)$/i.test(chdInputPath)) {
    await hydrateCueSidecars(chdInputPath, stagedInputPaths, trace);
  }
  return chdInputPath;
};

const createBrowserChdRuntime = (workerIo: RuntimeWorkerIo): Pick<RomSpecificRuntimeAdapter, "createChd"> => ({
  createChd: async ({
    source,
    fileName,
    outputName,
    imageFiles,
    mode,
    sourceMode,
    cueFilePath,
    threads,
    compressionCodecs,
    compressionProfile,
    logLevel,
    onLog,
    onProgress,
    signal,
  }) => {
    const workerInput = await workerIo.stageSource({
      fallbackFileName: fileName || "input.bin",
      pathPrefix: CHD_ROM_SPECIFIC_FORMAT.pathPrefix.create,
      scope: CHD_ROM_SPECIFIC_FORMAT.scope,
      source,
      trace: { logLevel, onLog },
    });
    const stagedImageSources = await stageChdImageSources(workerIo, imageFiles, { logLevel, onLog });
    const cueScope = createRomWeaverOutputScope();

    try {
      const stagedInputPaths = [workerInput.filePath, ...stagedImageSources.map((entry) => entry.filePath)];
      const requestedMode = String(sourceMode || mode || "")
        .trim()
        .toLowerCase();
      const chdInputPath = await prepareChdInputSheet({
        cueFilePath,
        imageFiles,
        isolatedRootPath: cueScope.rootPath,
        requestedMode,
        sourcePath: workerInput.filePath,
        stagedImageSources,
        stagedInputPaths,
        trace: { logLevel, onLog },
      });
      const outputFileName = outputName || "output.chd";
      const codecs = normalizeCodecEntries(compressionCodecs);
      const result = await invokeRomWeaverCompressionCreateWorker(
        {
          codecs,
          levelProfile: compressionProfile,
          format: getChdCreateFormat(requestedMode),
          inputPaths: [chdInputPath],
          invalidateMountCacheBeforeRun: true,
          knownInputPaths: uniqueNonEmptyStrings([...stagedInputPaths, chdInputPath]),
          logLevel,
          outputFileName,
          signal,
          threads,
        },
        onProgress,
        onLog,
      );
      return workerIo.createWorkerOutput(
        outputName ? { ...result, fileName: outputName } : result,
        outputName || outputFileName,
        "CHD compression worker did not return browser output",
      );
    } finally {
      await cueScope.cleanup().catch(() => undefined);
      await workerInput.cleanup().catch(() => undefined);
      await Promise.all(stagedImageSources.map((imageSource) => imageSource.cleanup().catch(() => undefined)));
    }
  },
});

export {
  createBrowserChdRuntime,
  hydrateCueSidecars,
  isolateStagedCue,
  pointSheetAtStagedTracks,
  stripPrimaryChdTrackSuffix,
};
