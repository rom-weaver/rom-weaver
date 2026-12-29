import {
  getRomSpecificExtractedFileName,
  ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY,
} from "../../lib/compression/container-format-registry.ts";
import { parseGdiFileReferences, replaceGdiFileReferences } from "../../workers/protocol/gdi-file-utils.ts";
import { replaceCuePatchFileName } from "../../lib/input/rom-specific-file-utils.ts";
import { getPathBaseName } from "../../lib/path-utils.ts";
import { createRomWeaverOutputScope } from "../../lib/runtime/run-output-paths.ts";
import { romTypeFromEmittedFile } from "../../lib/runtime/run-result-parsing.ts";
import {
  invokeRomWeaverCompressionCreateWorker,
  invokeRomWeaverIngestWorker,
  normalizeCodecEntries,
} from "../../lib/runtime/wasm-command-runtime.ts";
import type { RomSpecificRuntimeAdapter } from "../../lib/runtime/workflow-runtime-core.ts";
import {
  attachRomSpecificOutputMetadata,
  createCompressionExtractResult,
} from "../../lib/runtime/workflow-runtime-worker-helpers.ts";
import type { RuntimeWorkerIo } from "../../types/workflow-runtime-adapter.ts";
import {
  getBrowserVirtualFileSource,
  updateBrowserVirtualFileSource,
} from "../../workers/protocol/browser-virtual-files.ts";
import { readStagedCueText } from "./disc-sheet-staging.ts";
import { ROM_WEAVER_CHD_CREATE_MODES } from "../../wasm/generated/rom-weaver-format-metadata.ts";
import { parseCueFile, replaceCueFileReferences } from "../../workers/protocol/cue-file-utils.ts";
import {
  EXTRACT_CHECKSUM_ALGORITHMS,
  type ExtractedFileEntry,
  emitBrowserWorkflowTrace,
  findExtractedFile,
  getFileStem,
  getPathDerivedFileName,
  getPathDirectory,
  joinPath,
  normalizeEntryPath,
  normalizeRomSpecificEntryNameForSource,
  uniqueNonEmptyStrings,
} from "./workflow-runtime-helpers.ts";
import { browserVfs, writeTextToBrowserVfs } from "./workflow-runtime-vfs-cleanup.ts";

const CHD_SINGLE_BIN_OUTPUT_REGEX = /\.bin$/i;
const CHD_ROM_SPECIFIC_FORMAT = ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY.chd;

const getChdCdOutputFileName = (fileName: string, extension: "bin" | "cue"): string =>
  `${getFileStem(getPathBaseName(fileName, "input.chd")) || "input"}.${extension}`;

const stripPrimaryChdTrackSuffix = (fileName: string): string => fileName.replace(/ \(Track 0*1\)(?=\.bin$)/i, "");

const getChdExtractedOutputName = ({
  directOutputFileName,
  entry,
  fileName,
  normalizedFileName,
  outputName,
  primaryFile,
  shouldSplitBin,
}: {
  directOutputFileName: string;
  entry: ExtractedFileEntry;
  fileName: string;
  normalizedFileName: string | undefined;
  outputName: string | undefined;
  primaryFile: ExtractedFileEntry | null | undefined;
  shouldSplitBin: boolean;
}) => {
  const isCue = String(entry.kind || "").toLowerCase() === "cue" || /\.cue$/i.test(entry.fileName || entry.path || "");
  const isPrimaryDataOutput =
    !isCue &&
    !!primaryFile &&
    normalizeEntryPath(entry.path || entry.fileName) === normalizeEntryPath(primaryFile.path || primaryFile.fileName);
  if (isPrimaryDataOutput && outputName) return stripPrimaryChdTrackSuffix(outputName);
  if (isPrimaryDataOutput && shouldSplitBin)
    return stripPrimaryChdTrackSuffix(normalizedFileName || entry.fileName || "") || directOutputFileName || fileName;
  if (isPrimaryDataOutput && !shouldSplitBin && outputName) return outputName;
  return normalizedFileName || entry.fileName || directOutputFileName || fileName;
};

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

// Rewrite a staged `.cue` or `.gdi` so its track references name the separately staged track files.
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

// Resolve the path the engine compresses: the source itself, or the disc sheet once it names its staged
// tracks. Every file the engine must see is added to `stagedInputPaths`.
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

type ChdOutputNames = {
  actualOutputFileName: string;
  directOutputFileName: string;
  directOutputPath: string;
  fileName: string;
  outputName: string | undefined;
  shouldSplitBin: boolean;
  stagedOutputFileName: string;
  stagedSourceFileName: string;
};

// The name the engine gives a single-file extraction. A CD writes several files, so it has none.
const getChdDirectOutputFileName = (
  fileName: string,
  mode: ChdCreateInput["mode"],
  shouldPreseedSingleBinCdOutputs: boolean,
): string => {
  if (mode === "cd") return "";
  if (shouldPreseedSingleBinCdOutputs) return getChdCdOutputFileName(fileName, "bin");
  return getRomSpecificExtractedFileName("chd", { fileName, metadata: { format: mode || undefined } });
};

const isChdCueOutput = (entry: ExtractedFileEntry | null | undefined) =>
  !!entry && (String(entry.kind || "").toLowerCase() === "cue" || /\.cue$/i.test(entry.fileName || entry.path || ""));

const sameExtractedFile = (left: ExtractedFileEntry | null | undefined, right: ExtractedFileEntry | null | undefined) =>
  !!(left && right) &&
  normalizeEntryPath(left.path || left.fileName) === normalizeEntryPath(right.path || right.fileName);

const pushUniqueExtractedFile = (entries: ExtractedFileEntry[], entry: ExtractedFileEntry | null | undefined) => {
  if (!entry) return;
  if (entries.some((candidate) => sameExtractedFile(candidate, entry))) return;
  entries.push(entry);
};

const findPrimaryChdFile = (
  assets: ExtractedFileEntry[],
  dataFiles: ExtractedFileEntry[],
  {
    actualOutputFileName,
    directOutputFileName,
    directOutputPath,
    fileName,
    outputName,
    stagedOutputFileName,
  }: ChdOutputNames,
): ExtractedFileEntry | undefined => {
  for (const expectedName of [outputName, actualOutputFileName, stagedOutputFileName]) {
    const expectedFile = expectedName ? findExtractedFile(assets, expectedName) : null;
    if (expectedFile) return expectedFile;
  }
  if (dataFiles[0]) return dataFiles[0];
  if (directOutputPath)
    return {
      fileName: directOutputFileName || stagedOutputFileName || actualOutputFileName || fileName,
      path: directOutputPath,
    };
  return assets[0];
};

const selectChdOutputs = (assets: ExtractedFileEntry[], names: ChdOutputNames) => {
  const cue = assets.find((entry) => entry.kind === "cue") || assets.find((entry) => /\.cue$/i.test(entry.fileName));
  const dataFiles = assets.filter((entry) => !isChdCueOutput(entry));
  const primary = findPrimaryChdFile(assets, dataFiles, names);
  const outputFiles: ExtractedFileEntry[] = [];
  pushUniqueExtractedFile(outputFiles, cue);
  if (!isChdCueOutput(primary)) pushUniqueExtractedFile(outputFiles, primary);
  for (const entry of dataFiles) pushUniqueExtractedFile(outputFiles, entry);
  return {
    cueFile: cue,
    outputFiles,
    primaryFile: primary,
  };
};

const createChdOutput = async (
  workerIo: RuntimeWorkerIo,
  {
    cleanup,
    entry,
    primaryFile,
  }: {
    cleanup: (() => Promise<void>) | undefined;
    entry: ExtractedFileEntry;
    primaryFile: ExtractedFileEntry | undefined;
  },
  { directOutputFileName, fileName, outputName, shouldSplitBin, stagedSourceFileName }: ChdOutputNames,
) => {
  const isCue = isChdCueOutput(entry);
  const normalizedFileName = normalizeRomSpecificEntryNameForSource(entry.fileName, stagedSourceFileName, fileName);
  const fileNameForOutput = getChdExtractedOutputName({
    directOutputFileName,
    entry,
    fileName,
    normalizedFileName,
    outputName,
    primaryFile,
    shouldSplitBin,
  });
  return workerIo.createWorkerOutput(
    {
      checksums: isCue ? undefined : entry.checksums,
      cleanup,
      fileName: fileNameForOutput,
      filePath: entry.path,
      romType: isCue ? undefined : romTypeFromEmittedFile(entry),
      size: entry.sizeBytes,
    },
    fileNameForOutput,
    "CHD extraction worker did not return browser output",
  );
};

const createChdOutputs = async (
  workerIo: RuntimeWorkerIo,
  outputScope: ReturnType<typeof createRomWeaverOutputScope>,
  { cueFile, outputFiles, primaryFile }: ReturnType<typeof selectChdOutputs>,
  names: ChdOutputNames,
) => {
  if (!outputFiles.length) throw new Error("CHD extraction did not emit any output files");
  const outputPaths = outputFiles.map((entry) => String(entry.path || "").trim());
  if (outputPaths.some((filePath) => !filePath)) {
    throw new Error("CHD extraction returned an output without a browser VFS path");
  }
  const outputCleanups = await outputScope.createOutputCleanups(outputPaths, (filePath) => browserVfs.remove(filePath));
  const outputs = [];
  try {
    for (const [index, entry] of outputFiles.entries()) {
      const output = await createChdOutput(workerIo, { cleanup: outputCleanups[index], entry, primaryFile }, names);
      outputs.push(output);
      if (!isChdCueOutput(entry)) attachRomSpecificOutputMetadata(output, { chdCuePath: cueFile?.path });
    }
  } catch (error) {
    await Promise.all(outputs.map((output) => output.dispose().catch(() => undefined)));
    await outputScope.cleanup().catch(() => undefined);
    throw error;
  }
  return createCompressionExtractResult(outputs);
};

const createBrowserChdRuntime = (
  workerIo: RuntimeWorkerIo,
): Pick<RomSpecificRuntimeAdapter, "createChd" | "extractChd"> => ({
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
  extractChd: async ({
    source,
    fileName,
    outputName,
    mode,
    splitBin,
    threads,
    logLevel,
    onLog,
    onProgress,
    signal,
  }) => {
    const workerSource = await workerIo.stageSource({
      fallbackFileName: fileName,
      pathPrefix: CHD_ROM_SPECIFIC_FORMAT.pathPrefix.extract,
      scope: CHD_ROM_SPECIFIC_FORMAT.scope,
      source,
      trace: { logLevel, onLog },
    });
    const outputScope = createRomWeaverOutputScope();
    let outputScopeAdopted = false;
    try {
      const outDirPath = outputScope.rootPath;
      const stagedSourceFileName = getPathDerivedFileName(workerSource.filePath, workerSource.fileName || fileName);
      const shouldPreseedSingleBinCdOutputs = mode !== "cd" && CHD_SINGLE_BIN_OUTPUT_REGEX.test(outputName || "");
      const actualOutputFileName = getChdDirectOutputFileName(fileName, mode, shouldPreseedSingleBinCdOutputs);
      const stagedOutputFileName = getChdDirectOutputFileName(
        stagedSourceFileName,
        mode,
        shouldPreseedSingleBinCdOutputs,
      );
      const shouldSplitBin = mode === "cd" && splitBin !== false;
      const directOutputFileName = outputName || actualOutputFileName;
      const directOutputPath = stagedOutputFileName ? joinPath(outDirPath, stagedOutputFileName) : "";
      const runExtract = () =>
        invokeRomWeaverIngestWorker(
          {
            checksumAlgorithms: [...EXTRACT_CHECKSUM_ALGORITHMS],
            invalidateMountCacheBeforeRun: !!workerSource.virtual,
            knownInputPaths: uniqueNonEmptyStrings([workerSource.filePath]),
            logLevel,
            outDirPath,
            select: [],
            signal,
            sourcePath: workerSource.filePath,
            splitBin: shouldSplitBin,
            threads,
          },
          onProgress,
          onLog,
        );
      const extracted = await runExtract();
      const names: ChdOutputNames = {
        actualOutputFileName,
        directOutputFileName,
        directOutputPath,
        fileName,
        outputName,
        shouldSplitBin,
        stagedOutputFileName,
        stagedSourceFileName,
      };
      const result = await createChdOutputs(workerIo, outputScope, selectChdOutputs(extracted.assets, names), names);
      outputScopeAdopted = true;
      return result;
    } finally {
      if (!outputScopeAdopted) await outputScope.cleanup().catch(() => undefined);
      await workerSource.cleanup().catch(() => undefined);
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
